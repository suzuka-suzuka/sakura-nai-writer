import type { Library, Story } from '../core/types'
import type { UserScript } from '../scripts/model'
import type { parseBackup } from './archive'
import type { Imported } from './formats'

export type ArchiveInput=
  | {type:'open';file:File}
  | {type:'story';story:Story}
  | {type:'backup';library:Library;stories:Story[];scripts:UserScript[]}
export type Opened={type:'story';data:Imported}|{type:'backup';data:ReturnType<typeof parseBackup>}
export type ArchiveReply={error:string}|{result:Blob|Opened}

export function fileJob<T extends ArchiveInput>(input:T,signal?:AbortSignal){
  type Result=T['type'] extends 'open'?Opened:Blob
  return new Promise<Result>((resolve,reject)=>{
    if(signal?.aborted){reject(signal.reason);return}
    const worker=new Worker(new URL('./archive.worker.ts',import.meta.url),{type:'module'})
    const timer=setTimeout(()=>fail(new Error('文件处理超时，请将较大的稿件分开处理')),120_000)
    function release(){
      clearTimeout(timer)
      signal?.removeEventListener('abort',abort)
      worker.terminate()
    }
    function fail(e:unknown){release();reject(e)}
    function abort(){fail(signal?.reason)}
    signal?.addEventListener('abort',abort,{once:true})
    worker.onmessage=(e:MessageEvent<ArchiveReply>)=>{
      if('error' in e.data)fail(new Error(e.data.error))
      else {release();resolve(e.data.result as Result)}
    }
    worker.onerror=()=>fail(new Error('无法在后台处理文件，请检查浏览器可用内存'))
    worker.onmessageerror=()=>fail(new Error('文件数据异常，未能完成操作'))
    try{worker.postMessage(input)}catch(e){fail(e)}
  })
}
