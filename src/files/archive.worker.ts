import { errorText } from '../core/utils'
import { parseBackup, backupZip, readFile, parseTextFile } from './archive'
import { storyFile } from './formats'
import type { ArchiveInput, ArchiveReply } from './background'

self.onmessage=async (message:MessageEvent<ArchiveInput>)=>{
  const job=message.data
  const send=(data:ArchiveReply)=>self.postMessage(data)
  try{
    if(job.type==='open'){
      const bytes=await readFile(job.file)
      if(/\.zip$/i.test(job.file.name))send({result:{type:'backup',data:parseBackup(bytes)}})
      else send({result:{type:'story',data:parseTextFile(new TextDecoder().decode(bytes),job.file.name)}})
    }else if(job.type==='story'){
      send({result:new Blob([JSON.stringify(storyFile(job.story))],{type:'application/json'})})
    }else{
      const zip=backupZip(job.stories,job.library,job.scripts)
      send({result:new Blob([Uint8Array.from(zip)],{type:'application/zip'})})
    }
  }catch(e){send({error:errorText(e)})}
}
