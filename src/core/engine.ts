import type { ContextInput, Endpoint, GenerationOptions, RequestPlan, Vocabulary } from './types'
import type { GenerationResult } from './transport'
import { uid } from './utils'

export type Work =
  | { type:'tokenize'; vocab:Vocabulary; strings:string[]; ids?:number[]; details?:boolean }
  | { type:'preview'; input:ContextInput; endpoint:Endpoint; options:GenerationOptions }
  | { type:'generate'; input:ContextInput; endpoint:Endpoint; options:GenerationOptions }
  | { type:'abort' }
export type Tokens = { counts:number[]; ids:number[]; pieces:string[]; decoded:string }
export type Reply = { id:string } & (
  | { type:'result'; result:GenerationResult|RequestPlan|Tokens }
  | { type:'error'; error:string }
  | { type:'progress'; text:string }
  | { type:'plan'; plan:RequestPlan }
)
type Handlers = { next:(value:Reply)=>void; fail:(e:Error)=>void }
let worker:Worker|undefined
const requests=new Map<string,Handlers>()
function getWorker(){
  if(!worker){
    worker=new Worker(new URL('./engine.worker.ts',import.meta.url),{type:'module'})
    worker.onmessage=(event:MessageEvent<Reply>)=>{
      const m=event.data
      requests.get(m.id)?.next(m)
    }
    worker.onerror=()=>{
      for(const job of requests.values())job.fail(new Error('分词线程加载失败，请刷新页面'))
      requests.clear()
      worker?.terminate()
      worker=undefined
    }
  }
  return worker
}
function run<T>(work:Work,signal?:AbortSignal,onText?:(text:string)=>void,onPlan?:(plan:RequestPlan)=>void):Promise<T>{
  return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(signal.reason);return}
    const thread=getWorker(),id=uid()
    function release(){requests.delete(id); signal?.removeEventListener('abort',abort)}
    function abort(){
      thread.postMessage({id,work:{type:'abort'}})
      release()
      reject(signal!.reason)
    }
    requests.set(id,{
      next(m){
        if(m.type==='progress'){onText?.(m.text);return}
        if(m.type==='plan'){onPlan?.(m.plan);return}
        release()
        if(m.type==='error')reject(new Error(m.error))
        else resolve(m.result as T)
      },
      fail(e){release();reject(e)},
    })
    signal?.addEventListener('abort',abort,{once:true})
    thread.postMessage({id,work})
  })
}
export const tokenize=(vocab:Vocabulary,strings:string[],details=false,ids?:number[])=>run<Tokens>({type:'tokenize',vocab,strings,details,ids})
export function preview(input:ContextInput,endpoint:Endpoint,options:GenerationOptions) {
  return run<RequestPlan>({type:'preview',input,endpoint:{...endpoint,key:''},options})
}
export function write(input:ContextInput,endpoint:Endpoint,options:GenerationOptions,signal:AbortSignal,
  onText:(text:string)=>void,onPlan:(plan:RequestPlan)=>void) {
  return run<GenerationResult>({type:'generate',input,endpoint,options},signal,onText,onPlan)
}
