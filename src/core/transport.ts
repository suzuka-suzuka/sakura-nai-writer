import type { Alternative, Endpoint, GenerationOptions, Probability, RequestPlan } from './types'
import { asArray, asString, clamp, errorText, isRecord, normalize } from './utils'
import { cleanKey, rootOf } from './endpoint'
import { unpackTokens, type Tokenizer } from './tokenizer'
import { validModel } from './models'

const MAX_RESPONSE=8*1024*1024
class ApiError extends Error {
  readonly status:number
  constructor(response:Response){
    super(statusText(response))
    this.status=response.status
  }
}
function statusText(response:Response) {
  const retry=response.headers.get('Retry-After')
  const reasons:Record<number,string>={
    400:'请求参数无效或上下文过长，请检查模型、输出长度和预设',
    401:'密钥无效或已过期，请检查当前服务的 API 密钥',402:'订阅或可用额度不足',
    403:'密钥没有访问此模型的权限，请检查订阅或更换模型',404:'未找到接口，请检查服务地址与请求协议',
    413:'请求过大，请缩短上下文',422:'服务无法识别请求参数，请核对模型与协议',
    429:'请求频率受限，'+(retry && /^\d+$/.test(retry)?'请在 '+retry+' 秒后手动重试':'请稍后手动重试'),
    500:'上游服务出现错误',502:'上游服务未返回有效结果',503:'暂时没有可用的模型线路，请稍后重试',504:'上游服务超时',
  }
  return 'HTTP '+response.status+' · '+(reasons[response.status]||'请求失败')
}
export async function request(endpoint:Endpoint,path:string,signal:AbortSignal,body?:Record<string,unknown>,accept='application/json'){
  const base=rootOf(endpoint)
  const key=cleanKey(endpoint.key)
  const url=(path==='/user/subscription'&&endpoint.provider==='official'?'https://image.novelai.net':base)+path
  let response:Response
  try{
    response=await fetch(url,{
      method:body?'POST':'GET',signal,redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',credentials:'omit',
      headers:{Authorization:'Bearer '+key,Accept:accept,...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined,
    })
  }catch(err){
    if(signal.aborted)throw signal.reason??err
    throw new Error('无法连接 '+new URL(url).host+'，请检查网络、地址、HTTPS 与跨域（CORS）设置')
  }
  if(!response.ok){
    await response.body?.cancel().catch(()=>undefined)
    throw new ApiError(response)
  }
  return response
}
async function readJson(res:Response) {
  if(!res.body)throw new Error('服务返回了空响应')
  const reader=res.body.getReader(),decoder=new TextDecoder()
  let text='',bytes=0
  try{
    for(;;){
      const part=await reader.read()
      if(part.done)break
      bytes+=part.value.length
      if(bytes>MAX_RESPONSE)throw new Error('响应过大，已中止请求')
      text+=decoder.decode(part.value,{stream:true})
    }
  }finally{await reader.cancel().catch(()=>undefined)}
  let value:unknown
  try{value=JSON.parse(text+decoder.decode())}catch{throw new Error('该地址未返回有效 JSON，请检查是否误填了网页地址')}
  if(!isRecord(value))throw new Error('服务返回了未知格式')
  return value
}
export async function discover(endpoint:Endpoint,signal:AbortSignal) {
  const response=await request(endpoint,'/oa/v1/models',signal)
  const data=await readJson(response)
  if(!Array.isArray(data.data))throw new Error('该接口没有返回模型列表，可以手动选择模型')
  return [...new Set(asArray(data.data).map(m=>isRecord(m)?asString(m.id):asString(m)).filter(validModel))]
}
export async function subscription(endpoint:Endpoint,signal:AbortSignal){
  const data=await readJson(await request(endpoint,'/user/subscription',signal))
  if(typeof data.tier!=='number')throw new Error('该接口不支持订阅信息查询')
  const quota=isRecord(data.perks)&&typeof data.perks.contextTokens==='number'?data.perks.contextTokens:undefined
  const imageKey=isRecord(data.relay)&&(data.relay.purpose==='image'||data.relay.unit==='Anlas')
  return {tier:data.tier,quota:quota&&quota>0?quota:undefined,active:data.active!==false,imageKey}
}

export async function probeConnection(endpoint:Endpoint,signal:AbortSignal):Promise<Endpoint>{
  const [listing,info]=await Promise.allSettled([discover(endpoint,signal),subscription(endpoint,signal)])
  const data=info.status==='fulfilled'?info.value:undefined
  if(endpoint.provider==='sakura'){
    // The relay accepts drawing keys on the account route too. That alone
    // cannot establish that this is a valid key for text generation.
    if(data?.imageKey)throw new Error('这是绘图密钥，请换用小说专用 Sakura Key')
    for(const result of [listing,info]){
      if(result.status==='rejected'&&result.reason instanceof ApiError){
        if(result.reason.status===403)throw new Error('HTTP 403 · 无法访问小说接口，请确认使用的是小说专用 Sakura Key')
        if(result.reason.status===401)throw result.reason
      }
    }
    if(data?.active===false)throw new Error('小说密钥已停用或过期，请更换 Sakura Key')
  }
  if(listing.status==='rejected'&&info.status==='rejected'){
    if(signal.aborted)throw new Error('连接超时，请检查网络')
    if(endpoint.provider!=='custom')throw listing.reason
    throw new Error(errorText(listing.reason)+'。仅提供原生生成接口的服务可以跳过测试，直接保存。')
  }
  return {...endpoint,models:listing.status==='fulfilled'?listing.value:undefined,tier:data?.tier,quota:data?.quota,subscriptionActive:data?.active}
}
const prob=(x:unknown)=>typeof x==='number'?clamp(Math.exp(x),0,1):0
function decodeSafe(tok:Tokenizer,ids:number[]) {
  try{return tok.decode(ids)}catch{return ''}
}
function nativeProb(log:unknown,tok:Tokenizer):Probability[] {
  if(!isRecord(log))return []
  function read(item:unknown):Alternative {
    const [codes,values]=asArray(item)
    const ids=asArray(codes).map(Number)
    const [before,after]=asArray(values)
    return {text:decodeSafe(tok,ids),probability:prob(after??before),id:ids[0]}
  }
  const chosen=read(asArray(log.chosen)[0])
  const alternatives=asArray(log.after??log.before).map(read).filter(a=>a.text)
  return chosen.text?[{...chosen,alternatives}]:[]
}
function completionProb(log:unknown,tok:Tokenizer):Probability[] {
  if(!isRecord(log))return []
  const ids=asArray(log.token_ids),words=asArray(log.tokens)
  return asArray(log.token_logprobs).map((p,i)=>{
    const top=asArray(log.top_logprobs)[i]
    const alternatives=isRecord(top)?Object.entries(top).map(([text,v])=>{
      const id=/^token_id:\d+$/.test(text)?Number(text.slice(9)):undefined
      return {text:id===undefined?text:decodeSafe(tok,[id]),id,probability:prob(v)}
    }):[]
    return {text:asString(words[i])||decodeSafe(tok,[Number(ids[i])]),probability:prob(p),alternatives}
  })
}
function cleanOutput(text:string,stops:string[],options:GenerationOptions,final:boolean) {
  const cut=stops.map(s=>text.indexOf(s)).filter(i=>i>=0)
  let out=cut.length?text.slice(0,Math.min(...cut)):text
  out=normalize(out.replace(/<\|(?:endoftext|eot_id|user|assistant|system)\|>[\s\S]*/,''))
  if(final && (options.trim||options.sentenceEnd)) {
    const complete=[...out.matchAll(/[。？！.!?…]+[”’」』"')）]*/gu)].at(-1)
    if(complete)out=out.slice(0,complete.index+complete[0].length)
  }
  return out
}
export type GenerationResult = { text:string; probabilities:Probability[] }
export async function interpret(res:Response,plan:RequestPlan,tok:Tokenizer,o:GenerationOptions,
  onText:(text:string)=>void,onActivity=()=>{}) :Promise<GenerationResult>{
  const native=plan.route.startsWith('/ai/')
  const type=res.headers.get('content-type')??''
  let text='',done=false,seen=false,received=0
  const probabilities:Probability[]=[]
  const tokenBuffer:number[]=[]
  const chunks:string[]=[]
  function append(data:unknown){
    if(done)return
    if(!isRecord(data)||data.error || (typeof data.statusCode==='number'&&data.statusCode>=400))throw new Error('生成过程中服务报告了错误')
    if(data.done===true||data.final===true)done=true
    const choice=asArray(data.choices)[0]
    if(isRecord(choice)){
      const ids=asArray(choice.token_ids).map(Number)
      if(ids.length){
        for(const id of ids){
          if(!Number.isInteger(id)||id<0||id>=tok.size)throw new Error('服务的分词格式与当前模型不一致')
          tokenBuffer.push(id)
        }
        text=tok.decode(tokenBuffer)
      }else text+=asString(choice.text)||asString(isRecord(choice.delta)?choice.delta.content:null)
      probabilities.push(...completionProb(choice.logprobs,tok))
      if(choice.finish_reason)done=true
    }else if(data.token!=null||data.output!=null){
      const raw=data.token??data.output
      if(typeof raw==='number'||Array.isArray(raw)||plan.encoding==='tokens'){
        const ids=typeof raw==='number'?[raw]:Array.isArray(raw)?raw.map(Number):unpackTokens(asString(raw),plan.vocab)
        const index=typeof data.ptr==='number'?data.ptr:tokenBuffer.length
        if(!Number.isInteger(index)||index<0||index>tokenBuffer.length+128)throw new Error('文本流的 Token 顺序无效')
        for(const id of ids)if(!Number.isInteger(id)||id<0||id>=tok.size)throw new Error('服务的分词格式与当前模型不一致')
        const at=Math.min(index,tokenBuffer.length)
        for(let i=0;i<ids.length;i++)tokenBuffer[at+i]=ids[i]
        text=tok.decode(tokenBuffer)
      }else{
        const part=asString(raw)
        if(data.output!=null&&text&&part.startsWith(text)) {chunks.length=0;chunks.push(part)}
        else if(typeof data.ptr==='number'&&Number.isSafeInteger(data.ptr)&&data.ptr>=0&&data.ptr<=chunks.length+128)chunks[data.ptr]=part
        else chunks.push(part)
        text=chunks.join('')
      }
      const logs=Array.isArray(data.logprobs)?data.logprobs:[data.logprobs]
      const next=logs.flatMap(entry=>nativeProb(entry,tok))
      const ptr=typeof data.ptr==='number'&&Number.isSafeInteger(data.ptr)&&data.ptr>=0?data.ptr:probabilities.length
      if(ptr<probabilities.length)probabilities.length=ptr
      for(const choice of next)probabilities.push(choice)
    } else if(data.final===true||data.done===true)done=true
    else return
    seen=true
    onText(cleanOutput(text.replace(/\uFFFD+$/,''),plan.stops,o,false))
  }
  if(type.includes('text/event-stream')||o.stream&&!type.includes('json')){
    if(!res.body)throw new Error('服务没有返回文本流')
    const reader=res.body.getReader(),decoder=new TextDecoder()
    let pending=''
    function parse(event:string){
      if(done)return
      const lines=event.split(/\r?\n/)
      if(lines.some(s=>/^event:\s*error\s*$/.test(s)))throw new Error('上游文本流返回错误')
      const payload=lines.filter(line=>line.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n').trim()
      if(!payload)return
      if(payload==='[DONE]'){done=true;return}
      let data:unknown
      try{data=JSON.parse(payload)}catch{throw new Error('文本流数据不完整，请检查服务的 SSE 格式')}
      append(data)
    }
    try{
      for(;;){
        const chunk=await reader.read()
        if(chunk.done)break
        onActivity()
        received+=chunk.value.byteLength
        if(received>MAX_RESPONSE)throw new Error('响应过大，已中止请求')
        pending+=decoder.decode(chunk.value,{stream:true})
        const events=pending.split(/\r?\n\r?\n/)
        pending=events.pop()!
        events.forEach(parse)
        if(done)break
      }
      pending+=decoder.decode()
      if(pending.trim()&&!done)parse(pending)
      if(!native&&!done)throw new Error('补全文本流提前断开，已保留收到的片段')
    } finally {await reader.cancel().catch(()=>undefined)}
  }else{
    if(Number(res.headers.get('Content-Length'))>MAX_RESPONSE)throw new Error('响应过大')
    append(await readJson(res))
  }
  if(!seen)throw new Error('响应中没有可读取的续写内容，请确认服务协议')
  const output=cleanOutput(text,plan.stops,o,true)
  if(!output)throw new Error('模型未返回正文，可能在开头就遇到了停止序列')
  return {text:output,probabilities}
}
export async function generate(endpoint:Endpoint,plan:RequestPlan,tok:Tokenizer,o:GenerationOptions,signal:AbortSignal,onText:(text:string)=>void) {
  const timeout=new AbortController()
  const combined=AbortSignal.any([signal,timeout.signal])
  let timer:ReturnType<typeof setTimeout>
  const reset=()=>{
    clearTimeout(timer)
    timer=setTimeout(()=>timeout.abort(new Error('等待上游超时，请检查网络或稍后重试')),90000)
  }
  reset()
  try{
    const response=await request(endpoint,plan.route,combined,plan.body,o.stream?'text/event-stream':'application/json')
    return await interpret(response,plan,tok,o,onText,reset)
  }catch(e){
    if(combined.aborted)throw combined.reason
    throw e
  }finally{clearTimeout(timer!)}
}
