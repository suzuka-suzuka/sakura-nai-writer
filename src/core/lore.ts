import { RE2JS } from 're2js'
import type { Bias, Condition, Direction, Ephemeral, LoreEntry } from './types'
import { placement } from './story'
import { evaluateRule } from './conditions'
import { uid } from './utils'

export interface Activation { entry:LoreEntry; key:string; active:boolean; reason:string }
function regexp(key:string){
  const matched=/^\$?\/(.+)\/([imsu]*)$/.exec(key)
  if(!matched)return
  const [,expression,flags]=matched
  if(expression.length>1024)throw new Error('正则表达式过长')
  return RE2JS.compile(expression, (flags.includes('i')?RE2JS.CASE_INSENSITIVE:0) |
    (flags.includes('m')?RE2JS.MULTILINE:0) | (flags.includes('s')?RE2JS.DOTALL:0))
}
export function keyMatches(key:string,text:string) {
  const exp=regexp(key)
  if(exp)return exp.test(text)
  const lowered=text.toLocaleLowerCase()
  return key.split('&').every(s=>!!s.trim()&&lowered.includes(s.trim().toLocaleLowerCase()))
}
export function lastKeyword(key:string,text:string) {
  if(!key)return -1
  try{
    const exp=regexp(key)
    if(exp){
      const hits=exp.matcher(text)
      let last=-1
      while(hits.find())last=hits.start()
      return last
    }
    return Math.max(...key.split('&').map(k=>text.toLowerCase().lastIndexOf(k.trim().toLowerCase())))
  }catch{return -1}
}
export function activateLore(s:Direction,text:string,step:number,extra:string,random=Math.random) {
  const disabled=new Set(s.lorebook.categories.filter(c=>!c.enabled).map(c=>c.id))
  const chances=new Map<Condition,number>()
  const roll=(c:Condition)=>{
    if(!chances.has(c))chances.set(c,random())
    return chances.get(c)!
  }
  let active=new Set<string>(),items:Activation[]=[]
  let lore=''
  // Re-evaluate all entries against the previous pass. This keeps a negated
  // dependency independent of the order of entries and detects unstable cycles.
  const seen=new Map<string,number>([['[]',-1]])
  const unstable=new Set<string>(),changed=new Map<string,number>()
  const limit=Math.min(128,s.lorebook.entries.length*2+6)
  for(let pass=0;pass<limit;pass++){
    const ctx={text:{story:text,memory:s.memory,an:s.note,lore},step,model:s.model,adventure:s.mode==='adventure',active,roll,match:keyMatches}
    const other=extra+'\n'+lore
    items=s.lorebook.entries.map((entry):Activation=>{
      const off=(reason:string)=>({entry,active:false,key:'',reason})
      if(!entry.enabled)return off('已停用')
      if(disabled.has(entry.category))return off('分类已停用')
      if(unstable.has(entry.id))return off('关联条件未收敛')
      try{
        const recent=entry.searchRange>0?text.slice(-entry.searchRange):''
        const source=entry.nonStoryActivatable?recent+'\n'+other:recent
        const matches=entry.keys.filter(k=>keyMatches(k,source))
        const keyHit=matches.length>0&&(!entry.matchAll||matches.length===entry.keys.length)
        const trigger=entry.forceActivation||keyHit
        const optional=entry.conditions??[]
        const test=(c:Condition)=>evaluateRule(c,ctx)
        if(entry.requireConditions&&optional.length){
          if((entry.keys.length&&!trigger)||!optional.every(test))return off('条件不符')
        }else if(!trigger&&!optional.some(test))return off(optional.length?'条件不符':'未匹配')
        const key=matches.sort((a,b)=>lastKeyword(b,recent)-lastKeyword(a,recent))[0]??''
        return {entry,active:true,key,reason:entry.forceActivation?'始终启用':keyHit?(keyMatches(key,recent)?'关键词':'级联触发'):'条件满足'}
      }catch{return off('正则表达式无效')}
    })
    const next=new Set(items.filter(a=>a.active).map(a=>a.entry.id))
    if(active.size===next.size&&[...active].every(id=>next.has(id)))return items
    for(const a of items)if(a.active!==active.has(a.entry.id))changed.set(a.entry.id,pass)
    const signature=JSON.stringify([...next])
    const last=seen.get(signature)
    if(last!==undefined){
      // Only quarantine entries that changed inside this cycle. Stable
      // conditions elsewhere in the same lorebook must continue to work.
      for(const [id,when] of changed)if(when>last){unstable.add(id);next.delete(id)}
      seen.clear()
    }else seen.set(signature,pass)
    active=next
    lore=items.filter(a=>active.has(a.entry.id)).map(a=>a.entry.text).join('\n')
  }
  for(const a of items)if(unstable.has(a.entry.id)||(changed.get(a.entry.id)??-1)>=limit-2){
    a.active=false
    a.reason='关联条件未收敛'
  }
  return items
}
export function activeBiases(s:Direction,active:string[]){
  const ids=new Set(active), categories=new Set<string>()
  const result:Bias[]=s.bias.filter(b=>b.enabled)
  if(s.defaultBias)result.push({id:'default-breaks',enabled:true,phrases:['***','⁂'],bias:-.12,ensureSequenceFinish:false,generateOnce:false,whenInactive:false})
  for(const entry of s.lorebook.entries){
    if(!entry.enabled || s.lorebook.categories.some(c=>c.id===entry.category&&!c.enabled))continue
    const trigger=ids.has(entry.id)
    if(trigger)categories.add(entry.category)
    result.push(...entry.loreBiasGroups.filter(b=>b.enabled && trigger!==b.whenInactive))
  }
  for(const c of s.lorebook.categories)if(c.enabled)
    result.push(...c.bias.filter(b=>b.enabled && categories.has(c.id)!==b.whenInactive))
  return result
}
export function parseEphemeral(input:string,step:number):Ephemeral {
  const m=/^\{(!)?(?:(\d+)?([+-]\d+)?(r)?(?:~(\d+))?,)?([+-]?\d+):([\s\S]+)\}$/i.exec(input.trim())
  if(!m)throw new Error('请使用 {+3~10,-2:临时内容}，可用 +3r 表示每 3 步重复')
  const [,neg,start,delay,repeat,duration,at,text]=m
  const position=Number(at)
  const entry={id:uid(),startingStep:start?Number(start):step,delay:Number(delay??0),duration:Number(duration??1),
    repeat:!!repeat,reverse:!!neg,text:text.replace(/\\n/g,'\n'),
    contextConfig:placement({budgetPriority:-10000,reservedTokens:1,insertionPosition:position,trimDirection:'doNotTrim',
      maximumTrimType:'newline',suffix:position===-1?'':'\n'})}
  if([position,entry.startingStep,entry.delay,entry.duration].some(n=>!Number.isSafeInteger(n)||Math.abs(n)>1e6))
    throw new Error('步数或位置超过有效范围')
  return entry
}
export function isDue(e:Ephemeral,step:number) {
  const elapsed=step-e.startingStep-e.delay
  const active=elapsed>=0&&(e.duration===0||(!e.repeat||e.delay<=0?elapsed<e.duration:elapsed%e.delay<e.duration))
  return active!==!!e.reverse
}
