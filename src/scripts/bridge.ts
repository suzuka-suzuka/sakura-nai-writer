import type { ContextInput, Direction, Manuscript, SelectionRange, Story } from '../core/types'
import { asString, isRecord, normalize } from '../core/utils'
import { editDirection, parseParameters } from '../core/models'
import { commit, editChange, plain, storyStep } from '../core/manuscript'
import { parseLorebook } from '../files/formats'
import type { ScriptData, ScriptMessage, ScriptResult } from './model'

export function scriptData(story:Story,selection:SelectionRange,input?:ContextInput):ScriptData {
  const s=input?.settings??story.settings
  return {title:story.title,description:story.description,storyId:story.id,model:s.model,parameters:s.parameters,mode:s.mode,
    memory:s.memory,note:s.note,system:s.system,prefill:s.prefill,lorebook:s.lorebook,
    text:input?.text??plain(story.doc.runs),step:input?.step??storyStep(story.doc),selection}
}
export function validatedData(original:ScriptData,result:ScriptResult){
  const data=result.data
  if(!isRecord(data))throw new Error('脚本没有返回有效的稿件')
  const clean={...original}
  for(const k of ['title','description','memory','note','system','prefill','text'] as const){
    if(typeof data[k]!=='string')throw new Error('脚本返回了非法的文本')
    clean[k]=normalize(data[k])
  }
  if(data.title.length>500)throw new Error('脚本返回的故事标题过长')
  if(JSON.stringify(data.parameters)!==JSON.stringify(original.parameters))clean.parameters=parseParameters(data.parameters,original.parameters)
  if(JSON.stringify(data.lorebook)!==JSON.stringify(original.lorebook)){
    clean.lorebook=parseLorebook(data.lorebook)
    const ids=[...clean.lorebook.categories,...clean.lorebook.entries].map(x=>x.id)
    if(ids.length!==new Set(ids).size)throw new Error('脚本写入了重复的设定 ID')
  }
  return clean
}
export function withScriptSettings(settings:Direction,data:ScriptData):Direction{
  const {memory,note,system,prefill,lorebook,parameters}=data
  const sampling=settings.parameters===parameters?{}:{parameters,preset:'',basePreset:settings.preset||settings.basePreset}
  return editDirection(settings,{memory,note,system,prefill,lorebook,...sampling})
}
export function applyScriptText(doc:Manuscript,next:string,label:string){
  const before=plain(doc.runs)
  if(before===next)return doc
  // Restrict the change to the edited span to retain surrounding formatting,
  // authorship and branch history. Avoid cutting an emoji in half.
  let start=0, tail=0
  while(start<before.length&&before[start]===next[start])start++
  if(start&&/[\ud800-\udbff]/.test(before[start-1]))start--
  while(tail<Math.min(before.length,next.length)-start&&before.at(-tail-1)===next.at(-tail-1))tail++
  if(tail&&/[\udc00-\udfff]/.test(before.at(-tail)!))tail--
  return commit(doc,[editChange(doc.runs,start,before.length-tail,next.slice(start,next.length-tail),false)],{label,kind:'edit'})
}
export function messagesFromPrompt(text:string):ScriptMessage[]{
  const marks=[...text.matchAll(/<\|(system|user|assistant)\|>\n/g)]
  if(!marks.length)return [{role:'assistant',content:text}]
  return marks.map((m,i)=>{
    const role=m[1] as ScriptMessage['role']
    let content=text.slice(m.index+m[0].length,marks[i+1]?.index)
    if(role==='user')content=content.replace(/\/nothink$/,'')
    if(role==='assistant')content=content.replace(/^<think><\/think>\n/,'')
    return {role,content}
  })
}
export function promptFromMessages(messages:ScriptMessage[]){
  if(!Array.isArray(messages)||!messages.length)throw new Error('脚本返回的消息列表为空')
  return '[gMASK]<sop>'+messages.map(m=>{
    if(!isRecord(m)||!['system','assistant','user'].includes(asString(m.role))||typeof m.content!=='string')
      throw new Error('脚本返回的消息格式错误')
    const prefix='<|'+m.role+'|>\n'
    if(m.role==='user')return prefix+m.content+'/nothink'
    if(m.role==='assistant'&&!m.content.startsWith('<think>'))return prefix+'<think></think>\n'+m.content
    return prefix+m.content
  }).join('')
}
