import type { ContextInput, Endpoint, Preferences, SelectionRange, Story } from '../core/types'
import { errorText } from '../core/utils'
import { modern, protocolFor } from '../core/models'
import { preview } from '../core/engine'
import { messagesFromPrompt, promptFromMessages, scriptData, validatedData, withScriptSettings } from './bridge'
import { scriptsSuspended, type ScriptEvent, type ScriptResult, type UserScript } from './model'

class Session {
  private worker=new Worker(new URL('./script.worker.ts',import.meta.url),{type:'module'})
  hooks:string[]=[]
  storage:UserScript['storage']
  readonly item:UserScript
  private signal:AbortSignal
  constructor(item:UserScript,signal:AbortSignal){
    this.item=item
    this.storage=item.storage
    this.signal=signal
  }
  run(event:ScriptEvent):Promise<ScriptResult>{
    return new Promise((resolve,reject)=>{
      const {worker,signal,item}=this
      function release(){
        clearTimeout(timer)
        signal.removeEventListener('abort',abort)
        worker.onerror=null
        worker.onmessage=null
      }
      function abort(){release();reject(signal.reason)}
      function fail(e:string){release();reject(new Error('脚本「'+item.script.name+'」运行失败。'+e.slice(0,400)))}
      const timer=setTimeout(()=>fail('加载或运行超时'),event.type==='before'||event.type==='manual'?9000:2500)
      if(signal.aborted){abort();return}
      signal.addEventListener('abort',abort,{once:true})
      worker.onmessage=(ev:MessageEvent<{error?:string;result?:ScriptResult}>)=>{
        const r=ev.data.result
        if(!r){fail(ev.data.error||'脚本没有返回结果');return}
        release()
        this.hooks=r.hooks
        this.storage=r.storage
        resolve(r)
      }
      worker.onerror=e=>{e.preventDefault();fail(e.message||'无法加载本地脚本运行环境')}
      try{worker.postMessage(event)}catch(e){fail(errorText(e))}
    })
  }
  close(){this.worker.terminate()}
}
export async function manualScript(item:UserScript,story:Story,selection:SelectionRange,signal:AbortSignal){
  if(scriptsSuspended)throw new Error('当前页面已禁用脚本')
  const session=new Session(item,signal)
  const data=scriptData(story,selection)
  try{
    const result=await session.run({type:'manual',item,data,dryRun:true})
    const next=validatedData(data,result)
    const changes:string[]=[]
    for(const [k,label] of Object.entries({title:'标题',description:'简介',text:'正文',memory:'记忆',note:'作者注',system:'系统提示',prefill:'预填',lorebook:'设定集',parameters:'生成参数'})){
      if(next[k as keyof typeof data]!==data[k as keyof typeof data])changes.push(label)
    }
    if(JSON.stringify(result.storage)!==JSON.stringify(item.storage))changes.push('脚本存储')
    return {result,next,changes,original:data}
  }finally{session.close()}
}

export class ScriptPipeline {
  private sessions:Session[]=[]
  async prepare(items:UserScript[],story:Story,selection:SelectionRange,input:ContextInput,endpoint:Endpoint,prefs:Preferences,signal:AbortSignal,dryRun=false){
    if(scriptsSuspended||!items.length)return input
    if(items.length>8)throw new Error('同时启用的脚本超过 8 个，请在高级设置中关闭部分脚本')
    let data=scriptData(story,selection,input)
    for(const item of items){
      const session=new Session(item,signal)
      this.sessions.push(session)
      const result=await session.run({type:'before',item,data,dryRun})
      if(result.stop)throw new Error('脚本「'+item.script.name+'」已取消生成')
      data=validatedData(data,result)
    }
    const next:ContextInput={...input,settings:withScriptSettings(input.settings,data),text:data.text,
      scriptNames:items.map(s=>s.script.name.slice(0,100))}
    if(modern(data.model)&&protocolFor(data.model,endpoint.protocol)==='completions'&&this.sessions.some(s=>s.hooks.includes('onContextBuilt'))){
      const plan=await preview(next,endpoint,prefs)
      const initial=messagesFromPrompt(plan.context.text)
      let messages=initial
      for(const session of this.sessions)if(session.hooks.includes('onContextBuilt')){
        const result=await session.run({type:'context',messages,dryRun})
        if(result.messages)messages=result.messages
      }
      if(JSON.stringify(initial)!==JSON.stringify(messages))next.scriptPrompt=promptFromMessages(messages)
    }
    return next
  }
  async finish(answer:string){
    let text=answer
    for(const session of this.sessions)if(session.hooks.includes('onResponse')||session.hooks.includes('onGenerationEnd')){
      const result=await session.run({type:'after',text})
      if(typeof result.text!=='string')throw new Error('脚本未返回有效的续写内容')
      text=result.text
    }
    const storage=new Map<string,UserScript['storage']>()
    for(const s of this.sessions){
      if(JSON.stringify(s.item.storage)!==JSON.stringify(s.storage))storage.set(s.item.containerId,s.storage)
    }
    return {text,storage}
  }
  close(){
    for(const s of this.sessions)s.close()
    this.sessions=[]
  }
}
