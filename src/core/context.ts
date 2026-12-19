import type { Action, ContextInput, ContextItem, ContextReport, Direction, Placement } from './types'
import type { Tokenizer } from './tokenizer'
import { defaultContext, maxContext, modern } from './models'
import { activateLore, activeBiases, isDue, lastKeyword } from './lore'
import { buildAttg } from './story'
import { clamp } from './utils'

type Field = { id:string; name:string; raw:string; cfg:Placement; key?:string; relative?:boolean; reason?:string; skip?:boolean; hidden?:boolean }
type Allocated = Field & { content:string; report:ContextItem }
const sentences= /(?:[。！？!?…]+|[.]+(?=\s|$))[”’」』"']*\s*|\n+/gu
function breakpoints(text:string,unit:Placement['insertionType'],tok:Tokenizer){
  const offsets=[0]
  if(unit==='token')return tok.boundaries(tok.encode(text))
  for(const match of text.matchAll(unit==='newline'?/\n/g:sentences)) offsets.push(match.index+match[0].length)
  if(offsets.at(-1)!==text.length)offsets.push(text.length)
  return offsets
}
const limitOf=(n:number,budget:number)=>n>0&&n<=1?Math.floor(n*budget):Math.floor(n)
const wrapped=(text:string,c:Placement)=>text?c.prefix+text+c.suffix:''

export function fitText(raw:string,cfg:Placement,budget:number,tok:Tokenizer) {
  if(!raw||budget<=0)return ''
  const full=wrapped(raw,cfg)
  if(tok.encode(full).length<=budget)return full
  if(cfg.trimDirection==='doNotTrim')return ''
  const spare=budget-tok.encode(cfg.prefix).length-tok.encode(cfg.suffix).length
  if(spare<=0)return ''
  const top=cfg.trimDirection==='trimTop'
  const ids=tok.encode(raw)
  const clipped=tok.decode(top?ids.slice(-spare):ids.slice(0,spare))
    .replace(top?/^\uFFFD+/u:/\uFFFD+$/u,'')
  let piece=clipped
  if(cfg.maximumTrimType!=='token'){
    const points=breakpoints(raw,cfg.maximumTrimType,tok)
    piece=top?raw.slice(points.find(n=>n>=raw.length-clipped.length)??raw.length):
      raw.slice(0,points.findLast(n=>n<=clipped.length)??0)
  }
  // Merges can change at the prefix/suffix boundary. Always check the actual
  // re-encoded count and preserve complete Unicode code points.
  let result=wrapped(piece,cfg)
  if(tok.encode(result).length<=budget)return result
  const chars=Array.from(piece)
  let lo=0,hi=chars.length
  result=''
  while(lo<=hi){
    const mid=Math.floor((lo+hi)/2)
    const value=wrapped(chars.slice(top?chars.length-mid:0,top?undefined:mid).join(''),cfg)
    if(tok.encode(value).length<=budget){result=value;lo=mid+1}else hi=mid-1
  }
  return result
}
function insert(text:string,field:Allocated,tok:Tokenizer) {
  const {content,cfg}=field
  if(!content)return text
  if(!text)return content
  const position=cfg.insertionPosition
  if(!field.relative){
    if(position===0)return content+text
    if(position===-1)return text+(text.endsWith('\n')||content.startsWith('\n')||cfg.insertionType!=='newline'?'':'\n')+content
  }
  const offsets=breakpoints(text,cfg.insertionType,tok)
  let index=position<0?offsets.length+position:position
  if(field.relative&&field.key){
    const last=lastKeyword(field.key,text)
    if(last>=0){
      const after=offsets.findIndex(n=>n>last)
      index=after+position
    }
  }
  const pos=offsets[clamp(index,0,offsets.length-1)]
  return text.slice(0,pos)+content+text.slice(pos)
}
export function systemDefault(s:Direction) {
  return s.mode==='adventure'
    ? 'You narrate an interactive story in the second person. Describe the immediate consequences of the player’s action, leave choices to the player, and use the story’s language. 默认以中文叙述。'
    : 'Write literary fiction in the same language, voice and viewpoint as the passage. Continue directly from the last character without repeating existing text. Return prose only. 没有指定语言时使用简体中文。'
}
function instruction(a:Action,selected:string){
  const passage=selected?'\n<passage>\n'+selected+'\n</passage>':''
  const constraint='只输出处理后的文字，沿用原文语言。'
  switch(a.kind){
    case 'title':return '为这个故事取一个简短、有辨识度的标题。只写一个标题，不加书名号。'
    case 'comment':return '作为一位细心的读者，简短点评这段故事中最打动你的细节，再给出一条具体的后续情节建议。'+(a.instruction||'')
    case 'brainstorm':return '根据现有故事提出三种不同的后续发展。'+(a.instruction||'')
    case 'summary':return '请将上文整理为简短的故事记忆，记录人物关系、重要事件和未解悬念。只输出摘要。'+(a.instruction||'')
    case 'lore':return '为当前故事写一条简洁、具体的设定集条目。仅输出设定正文，不续写故事。\n'+a.instruction+(a.selection?'\n'+a.selection:'')
    case 'instruct':return a.instruction||''
    case 'rewrite':return '保持事实不变，用故事的语气重写以下片段。'+constraint+passage
    case 'expand':return '扩写以下片段，补充动作、环境与感官细节，不推进片段之外的剧情。'+constraint+passage
    case 'condense':return '精简以下片段，保留关键事实和情绪。'+constraint+passage
    case 'transform':return '按「'+a.instruction+'」的方向调整以下文字，变化强度 '+a.strength+'/10。'+constraint+passage
    case 'custom':return a.instruction+'\n'+constraint+passage
    default:return ''
  }
}
// Use the model's completion template so the last assistant passage remains
// open. In adventure mode the player's turns belong in user messages.
export function chatPrompt(s:Direction,background:string,body:string,task:string){
  if(!task && body.startsWith('[gMASK]'))return body
  const system=s.system===' '?'':s.system||systemDefault(s)
  const prefill=s.prefill.trim()?s.prefill.trimEnd()+'\n':''
  let out='[gMASK]<sop><|system|>\n'+system
  const user=(t:string)=>'<|user|>\n'+t+'/nothink'
  const assistant=(t:string)=>'<|assistant|>\n'+(t.startsWith('<think>')?'':'<think></think>\n')+t
  const turns:{role:'user'|'assistant';text:string}[]=[]
  const add=(role:'user'|'assistant',text:string)=>{
    const last=turns.at(-1)
    if(last?.role===role)last.text+='\n'+text
    else turns.push({role,text})
  }
  if(background.trim())add('user',background.trimEnd())
  const pattern=s.mode==='adventure'?/^(?:> (.+)|\{[ \t]+(.+?)[ \t]+\})[ \t]*\n?/gm:/^\{[ \t]+(.+?)[ \t]+\}[ \t]*\n?/gm
  let offset=0
  for(const m of body.matchAll(pattern)){
    if(m.index>offset)add('assistant',body.slice(offset,m.index))
    add('user',m[1]||m[2])
    offset=m.index+m[0].length
  }
  if(offset<body.length)add('assistant',body.slice(offset))
  if(task)add('user',task)
  if(!turns.length || turns[0].role==='assistant')turns.unshift({role:'user',text:'Write.'})
  if(turns.at(-1)?.role!=='assistant')turns.push({role:'assistant',text:''})
  for(const [i,t] of turns.entries())out+=t.role==='user'?user(t.text):assistant((i===turns.length-1?prefill:'')+t.text)
  return out
}
export function buildContext(input:ContextInput,tok:Tokenizer):ContextReport {
  const {settings:s,step,action}=input
  const useChat=modern(s.model)
  const selected='from' in action?input.text.slice(action.from,action.to):''
  const task=instruction(action,selected)
  const body='from' in action&&action.kind!=='continue'?input.text.slice(0,action.from):input.text
  let budget=(input.budget||Math.min(s.contextSize||defaultContext(s.model),maxContext(s.model)))-s.parameters.max_length
  if(budget<=0)throw new Error('上下文上限必须大于输出长度')
  const memory=[buildAttg(s),s.memory].filter(Boolean).join('\n')
  const activations=activateLore(s,body,step,[memory,s.note].join('\n'))
  const fields:Field[]=[
    {id:'memory',name:'记忆',raw:memory,cfg:s.placement.memory},
    {id:'story',name:'故事正文',raw:body,cfg:s.placement.story},
    {id:'note',name:'作者注',raw:s.note,cfg:s.placement.note},
  ]
  const grouped=new Map<string,string[]>(),privateGroups=new Set<string>()
  for(const {entry:e,key,active,reason} of activations){
    const category=s.lorebook.categories.find(c=>c.id===e.category)
    const raw=[category?.header,e.text].filter(Boolean).join('\n')
    if(category?.subcontext&&active){
      if(!grouped.has(category.id))grouped.set(category.id,[])
      grouped.get(category.id)!.push(raw)
      if(e.hidden)privateGroups.add(category.id)
    }else fields.push({id:e.id,name:e.displayName||'未命名条目',raw,cfg:e.contextConfig,relative:e.keyRelative,key,reason,skip:!active,hidden:e.hidden})
  }
  for(const [id,raw] of grouped){
    const category=s.lorebook.categories.find(c=>c.id===id)!
    fields.push({id,name:category.name,raw:raw.join('\n'),cfg:category.contextConfig,reason:'分类子上下文',hidden:privateGroups.has(id)})
  }
  for(const e of s.ephemeral)fields.push({id:e.id,name:'临时上下文',raw:e.text,cfg:e.contextConfig,
    reason:isDue(e,step)?'当前步生效':'当前步未生效',skip:!isDue(e,step)})
  const warnings:string[]=[]
  const envelope=(background:string,story:string)=>{
    const marker=s.preamble&&!story.startsWith('⁂')?'⁂\n':''
    return useChat?chatPrompt(s,background,marker+story,task):
      marker+background+story+(task?(story&&!story.endsWith('\n')?'\n':'')+'{ '+task+' }\n':'')
  }
  const overhead=tok.encode(envelope('','')).length
  if(overhead>=budget)throw new Error('系统提示或所选文字已超过上下文上限，请缩短后再试')
  let available=budget-overhead
  const sorted=fields.sort((a,b)=>b.cfg.budgetPriority-a.cfg.budgetPriority)
  const entries:Allocated[]=sorted.map(f=>{
    const original=!f.skip&&f.raw?tok.encode(wrapped(f.raw,f.cfg)).length:0
    const reserved=Math.min(original,limitOf(f.cfg.reservedTokens,available),limitOf(f.cfg.tokenBudget,available))
    const report:ContextItem={id:f.id,name:f.name,status:f.reason??'',key:f.key??'',text:'',tokens:0,original,
      reserved,priority:f.cfg.budgetPriority,included:false,hidden:f.hidden}
    return {...f,content:'',report}
  })
  // Derive the rollover phase from the full, untrimmed field sizes so
  // reopening a story and switching branches do not reset the window.
  if(input.rollover&&input.rollover>0){
    const overflow=entries.reduce((sum,e)=>sum+e.report.original,0)-available
    if(overflow>0){
      const extra=1+(overflow-1)%input.rollover
      available+=extra;budget+=extra
      for(const f of entries)f.report.reserved=Math.min(f.report.original,limitOf(f.cfg.reservedTokens,available),limitOf(f.cfg.tokenBudget,available))
    }
  }
  function allocate(total:number) {
    let reserveBudget=total
    for(const f of entries){
      f.report.reserved=Math.min(f.report.reserved,reserveBudget)
      reserveBudget-=f.report.reserved
    }
    let remaining=reserveBudget
    for(const f of entries){
      const {cfg,raw,report:r}=f
      const allowed=Math.min(remaining+r.reserved,limitOf(cfg.tokenBudget,available))
      f.content=f.skip?'':fitText(raw,cfg,allowed,tok)
      r.tokens=tok.encode(f.content).length
      remaining+=r.reserved-r.tokens
      r.text=f.content
      r.included=!!f.content
      r.status=f.skip?f.reason! : !raw?'空白':!f.content?'预算不足':r.tokens<r.original?'已裁剪':f.reason??'已加入'
    }
  }
  function assemble(redact=false){
    let background='',story=''
    // Allocate by priority, but wait for the story before positioning any
    // entry that depends on a keyword in it.
    const relatives:Allocated[]=[]
    let placedStory=false
    for(const item of entries){
      const f=redact&&item.hidden&&item.content?{...item,content:'〔隐藏的设定条目〕\n'}:item
      if(!f.content)continue
      if(!placedStory&&f.relative&&f.key){relatives.push(f);continue}
      if(useChat&&f.id!=='story'&&f.id!=='note'&&!f.relative&&f.cfg.budgetPriority>0) background=insert(background,f,tok)
      else story=insert(story,f,tok)
      if(f.id==='story'){
        placedStory=true
        for(const other of relatives)story=insert(story,other,tok)
        relatives.length=0
      }
    }
    for(const other of relatives)story=insert(story,other,tok)
    return envelope(background,story)
  }
  let total=available, text='', tokens=0
  for(let pass=0;pass<12;pass++){
    allocate(total)
    text=assemble()
    tokens=tok.encode(text).length
    if(tokens<=budget)break
    total=Math.max(0,total-(tokens-budget)-4)
  }
  if(tokens>budget)throw new Error('上下文仍超限，请减少固定设定或指令')
  const source=entries.find(f=>f.id==='story')!.report
  if(body&&!source.included)throw new Error('设定已占满上下文，无法放入正文。请降低设定的预留量或提高上下文上限')
  if(source.status==='已裁剪')warnings.push('正文已按预算裁剪，原稿保持完整')
  if(entries.some(f=>f.report.status==='正则表达式无效'))warnings.push('部分条目的正则表达式无效，请检查触发词')
  if(entries.some(f=>f.report.status==='关联条件未收敛'))warnings.push('部分条目之间存在不稳定的循环依赖，已跳过相关条件')
  if(entries.some(f=>f.report.status==='预算不足'))warnings.push('部分设定因预算不足未加入')
  const active=activations.filter(a=>a.active).map(a=>a.entry.id)
  const owners=new Map<string,string>()
  owners.set('default-breaks','默认分隔符偏好')
  for(const e of s.lorebook.entries)for(const g of e.loreBiasGroups)owners.set(g.id,e.displayName||'未命名条目')
  for(const c of s.lorebook.categories)for(const g of c.bias)owners.set(g.id,c.name||'未命名分类')
  const biases=activeBiases(s,active).filter(g=>g.phrases.length).map(g=>({name:owners.get(g.id)??'故事',count:g.phrases.length,value:g.bias}))
  const redacted=entries.some(f=>f.hidden&&f.content)?assemble(true):undefined
  return {text,tokens,budget,sourceTokens:source.original,items:entries.map(f=>f.report),active,warnings,redacted,biases}
}
