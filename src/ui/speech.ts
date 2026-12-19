import { useEffect } from 'react'
import { speechParts, voiceClip } from '../core/voice'
import { useStudio } from './common'

export function useSpeech(){
  const w=useStudio()
  useEffect(()=>{
    let active:AbortController|undefined
    let audio:HTMLAudioElement|undefined
    let clip=''
    const queue:string[]=[]
    function clearAudio(){
      audio?.pause()
      audio=undefined
      if(clip)URL.revokeObjectURL(clip)
      clip=''
    }
    function stop(){
      if(!active)return
      active.abort()
      active=undefined
      queue.length=0
      clearAudio()
      if('speechSynthesis' in window)window.speechSynthesis.cancel()
      w.update({speech:false})
    }
    w.stopSpeech=stop
    w.speak=async (text,enqueue=false)=>{
      if(active&&!enqueue){stop();return}
      if(!text.trim()){w.notify('没有可朗读的文字');return}
      const p=w.prefs,endpoint=w.endpoint
      const local=p.voiceSource==='local'
      if(!local&&!w.requestConnection())return
      if(local&& !('speechSynthesis' in window)){w.notify('此浏览器不支持本地语音朗读',true);return}
      for(const part of speechParts(text))queue.push(part)
      if(active)return
      const job=active=new AbortController()
      w.update({speech:true})
      try{
        while(queue.length&&!job.signal.aborted){
          const part=queue.shift()!
          if(local){
            const utterance=new SpeechSynthesisUtterance(part)
            const selected=window.speechSynthesis.getVoices().find(v=>v.voiceURI===p.voice)
            if(selected)utterance.voice=selected
            utterance.lang=selected?.lang??(/[\p{Script=Han}]/u.test(part)?'zh-CN':'en-US')
            utterance.rate=p.voiceSpeed;utterance.pitch=p.voicePitch
            await new Promise<void>((resolve,reject)=>{
              utterance.onend=()=>resolve()
              utterance.onerror=()=>reject(new Error('朗读失败，请检查浏览器的语音包'))
              job.signal.onabort=()=>resolve()
              window.speechSynthesis.speak(utterance)
            })
          }else{
            const blob=await voiceClip(part,p,endpoint,job.signal)
            if(job.signal.aborted)break
            clip=URL.createObjectURL(blob)
            const player=audio=new Audio(clip)
            player.playbackRate=p.voiceSpeed
            await new Promise<void>((resolve,reject)=>{
              job.signal.onabort=()=>resolve()
              player.onended=()=>resolve()
              player.onerror=()=>reject(new Error('语音播放失败'))
              void player.play().catch(reject)
            })
            if(active===job)clearAudio()
          }
        }
      }catch(e){if(!job.signal.aborted)w.fail(e)}
      finally{if(active===job)stop()}
    }
    return ()=>{stop();w.speak=undefined;w.stopSpeech=undefined}
  },[w])
}
