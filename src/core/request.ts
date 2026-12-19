import { buildContext } from './context'
import { activeBiases } from './lore'
import { activeBans } from './story'
import { availableSamplers, ERATO, inputLimit, KAYRA, legacy, modern, outputLimit, protocolFor, rolloverSize, samplerCodes, samplerParam, validModel, vocabulary } from './models'
import { packTokens, type Tokenizer } from './tokenizer'
import type { Bias, ContextInput, Direction, Endpoint, GenerationOptions, RequestPlan } from './types'
import { escaped, unique } from './utils'

function phraseIds(phrase:string,tok:Tokenizer,variants:boolean){
  const text=escaped(phrase)
  const numbers=/^\[\s*(\d+(?:[,\s]+\d+)*)\s*\]$/.exec(text)
  if(numbers){
    const ids=numbers[1].split(/[,\s]+/).map(Number)
    if(ids.some(id=>!Number.isSafeInteger(id)||id<0||id>=tok.size)) throw new Error('偏好或禁用词中有超出当前词表的 Token ID')
    return [ids]
  }
  if(text.startsWith('{')&&text.endsWith('}'))return [tok.encode(text.slice(1,-1))]
  const forms=variants&&/^[a-z]/i.test(text)?unique([text,text[0].toUpperCase()+text.slice(1),text.toLowerCase()]):[text]
  const all=variants?unique([...forms,...forms.map(s=>' '+s)]):forms
  return all.map(s=>tok.encode(s)).filter(ids=>ids.length)
}
const distinctIds = (sequences:number[][]) => [...new Map(sequences.filter(a=>a.length).map(a=>[a.join(),a])).values()]
function sequenceBias(groups:Bias[],tok:Tokenizer,variants:boolean) {
  return groups.flatMap(b=>distinctIds(b.phrases.flatMap(p=>phraseIds(p,tok,variants))).map(sequence=>({
    sequence,bias:b.bias,ensure_sequence_finish:b.ensureSequenceFinish,generate_once:b.generateOnce,
  })))
}
function nativeParams(s:Direction,tok:Tokenizer,stops:string[],groups:Bias[],o:GenerationOptions,encoding:Endpoint['nativeEncoding'],instruct:boolean) {
  const p=s.parameters
  const supported=availableSamplers(s.model)
  const names=p.order.filter(slot=>slot.enabled&&supported.includes(slot.id)).map(slot=>slot.id)
  const params:Record<string,unknown>={
    use_string:encoding==='text',max_length:p.max_length,min_length:Math.min(p.min_length,p.max_length),
    prefix:s.mode==='adventure'?'theme_textadventure':instruct&&!legacy(s.model)?'special_instruct':s.prefix||'vanilla',
    generate_until_sentence:o.sentenceEnd,return_full_text:false,use_cache:false,bracket_ban:s.banBrackets,
    order:names.map(id=>samplerCodes[id]),
    repetition_penalty:1+(p.repetition_penalty-1)*.075,
    repetition_penalty_frequency:p.repetition_penalty_frequency,repetition_penalty_presence:p.repetition_penalty_presence,
    phrase_rep_pen:p.phrase_rep_pen,
  }
  for(const id of names)for(const field of samplerParam[id])params[field]=p[field]
  if(names.includes('cfg'))params.cfg_uc=p.cfg_uc
  if(p.repetition_penalty_range)params.repetition_penalty_range=p.repetition_penalty_range
  if(p.repetition_penalty_slope)params.repetition_penalty_slope=p.repetition_penalty_slope
  if(p.repetition_penalty_default_whitelist)params.repetition_penalty_whitelist=[...new Set(tok.encode('\n.,!?;:"“”‘’()—…，。！？、：；「」'))]
  if(o.logprobs)params.num_logprobs=o.logprobs
  const ban=distinctIds(activeBans(s).flatMap(b=>phraseIds(b,tok,true)))
  if(ban.length>2048)throw new Error('禁用词展开后超过 2048 组')
  if(ban.length)params.bad_words_ids=ban
  if(stops.length)params.stop_sequences=distinctIds(stops.flatMap(t=>phraseIds(t,tok,false)))
  const biases=sequenceBias(groups,tok,true)
  if(biases.length>1024)throw new Error('短语偏好展开后超过 1024 组')
  if(biases.length)params.logit_bias_exp=biases
  return params
}
export function prepare(input: ContextInput,endpoint:Endpoint,o:GenerationOptions,tok:Tokenizer):RequestPlan {
  const requested=input.settings
  const max=outputLimit(requested.model,endpoint)
  const limited=requested.parameters.max_length>max
  const s=limited?{...requested,parameters:{...requested.parameters,max_length:max}}:requested
  const p=s.parameters
  if(!validModel(s.model))throw new Error('模型 ID 无效')
  if(!Number.isInteger(requested.parameters.max_length)||requested.parameters.max_length<1||requested.parameters.max_length>2048)throw new Error('输出长度需在 1 到 2048 之间')
  const protocol=protocolFor(s.model,endpoint.protocol)
  const vocab=vocabulary(s.model)
  const instruct=!['continue','inline'].includes(input.action.kind) || /(?:^|\n)\{ [^{}]+ \}\s*$/.test(input.text)
  const addStart=s.model===ERATO&&protocol==='native'
  const startToken='<|startoftext|>'
  const prefixBudget=addStart?tok.encode(startToken).length:0
  const buildInput={...input,settings:s,budget:(input.budget??inputLimit(s,endpoint))-prefixBudget,rollover:input.budget?0:rolloverSize(s,endpoint)}
  if(buildInput.budget<=s.parameters.max_length)throw new Error('上下文上限必须大于输出长度和起始标记的长度')
  const context=buildContext(buildInput,tok)
  if(limited)context.warnings.push('输出长度已保存为 '+requested.parameters.max_length+'，当前接口按 '+max+' 个 Token 生成')
  if(s.contextSize>inputLimit(s,endpoint))context.warnings.push('上下文上限已保存为 '+s.contextSize+'，当前可用 '+inputLimit(s,endpoint)+' 个 Token')
  if(input.scriptNames?.length)context.warnings.push('已运行脚本「'+input.scriptNames.join('」「')+'」')
  if(input.scriptPrompt!==undefined){
    context.text=input.scriptPrompt
    context.tokens=tok.encode(context.text).length
    if(context.tokens>context.budget)throw new Error('脚本修改后的提示超出上下文预算')
    if(context.redacted)context.redacted='〔脚本修改过的上下文含隐藏条目〕'
    context.warnings.push('脚本已修改消息，明细为修改前的各项用量')
  }
  context.budget+=prefixBudget
  const groups=activeBiases(s,context.active)
  const stops=unique([...s.stop.map(escaped),...(o.stopOnNewline?['\n']:[]),...(s.mode==='adventure'?['\n>']:[]),
    ...(modern(s.model)?['<|user|>','<|endoftext|>']:instruct?[' {{','{{']:[])])
  const stopTexts=stops.map(t=>tok.decode(phraseIds(t,tok,false)[0]??[])).filter(Boolean)
  const tokens=tok.encode(context.text)
  if(protocol==='completions'){
    const body:Record<string,unknown>={model:s.model,prompt:modern(s.model)?tokens:context.text,
      max_tokens:p.max_length,stream:o.stream,frequency_penalty:p.repetition_penalty_frequency,presence_penalty:p.repetition_penalty_presence}
    for(const slot of p.order)if(slot.enabled&&['temperature','top_k','top_p','min_p'].includes(slot.id)) {
      const name=slot.id as 'temperature'|'top_k'|'top_p'|'min_p'
      if(p[name]>0)body[name]=p[name]
    }
    if(o.logprobs)body.logprobs=o.logprobs
    if(stopTexts.length)body.stop=stopTexts
    const logitBias:Record<string,number>={}
    for(const {sequence,bias} of sequenceBias(groups,tok,false)){
      if(sequence.length>1&&!context.warnings.includes('此接口只对短语的第一个 Token 应用偏好'))context.warnings.push('此接口只对短语的第一个 Token 应用偏好')
      logitBias[sequence[0]]=bias
    }
    let skipped=0
    for(const b of activeBans(s)){
      const seq=phraseIds(b,tok,false)[0]
      if(seq?.length===1)logitBias[seq[0]]=-100
      else if(seq?.length>1)skipped++
    }
    if(skipped){
      context.skippedBans=skipped
      context.warnings.push('补全接口只能禁用单个 Token，已暂时跳过 '+skipped+' 个多 Token 禁用词')
    }
    if(Object.keys(logitBias).length)body.logit_bias=logitBias
    return {route:'/oa/v1/completions',body,context,stops:stopTexts,vocab,encoding:'text'}
  }
  const encoding=endpoint.nativeEncoding
  const params=nativeParams(s,tok,stops,groups,o,encoding,instruct)
  if(s.dynamicPenaltyRange)params.repetition_penalty_range=Math.max(1,context.items.find(f=>f.id==='story')?.tokens??0)
  if(addStart&&!context.text.startsWith(startToken)){
    context.text=startToken+context.text
    if(context.redacted)context.redacted=startToken+context.redacted
    tokens.unshift(...tok.encode(startToken))
    context.tokens=tokens.length
  }
  if((s.model===KAYRA||s.model===ERATO)&&p.max_length>250)context.warnings.push('输出长度可能超出订阅限制')
  const body={model:s.model,input:encoding==='text'?context.text:packTokens(tokens,vocab),parameters:params}
  return {route:o.stream?'/ai/generate-stream':'/ai/generate',body,context,stops:stopTexts,vocab,encoding}
}
