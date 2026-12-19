import { useEffect, useMemo, useRef, useState } from 'react'
import { AudioLines, Dice5, Download, Heart, Square } from 'lucide-react'
import type { Preferences } from '../core/types'
import { download, uid, unique } from '../core/utils'
import { speechParts, voiceClip } from '../core/voice'
import { Button, Field, IconButton, Select, Slider, Toggle, useStudio } from './common'

export function Voice({text}:{text?:string}){
  const w=useStudio(),p=w.prefs
  const [voices,setVoices]=useState<SpeechSynthesisVoice[]>([])
  const [sample,setSample]=useState(text||'列车缓缓驶过海湾。')
  const [progress,setProgress]=useState(0)
  const current=useRef<AbortController|null>(null)
  const parts=useMemo(()=>speechParts(sample),[sample])
  const local=p.voiceSource==='local'
  const favorite=p.voiceFavorites.includes(p.voiceSeed)
  const seeds=unique([...p.voiceFavorites,'Aini','Kayra','Clio','Calliope','Erato'])
  useEffect(()=>{
    if(!window.speechSynthesis)return
    const refresh=()=>setVoices(window.speechSynthesis.getVoices())
    refresh()
    window.speechSynthesis.addEventListener('voiceschanged',refresh)
    return ()=>window.speechSynthesis.removeEventListener('voiceschanged',refresh)
  },[])
  useEffect(()=>()=>current.current?.abort(),[])
  async function save(){
    if(!w.requestConnection()||!parts.length||current.current)return
    const controller=new AbortController()
    current.current=controller
    const files:Record<string,Uint8Array>={}
    let size=0
    try{
      for(const [i,part] of parts.entries()){
        setProgress(i+1)
        const blob=await voiceClip(part,p,w.endpoint,controller.signal)
        if(controller.signal.aborted)return
        if(parts.length===1){download(blob,w.story.title+'.mp3');return}
        size+=blob.size
        if(size>150*1024*1024)throw new Error('音频超过 150 MB，请分段下载')
        files[String(i+1).padStart(4,'0')+'.mp3']=new Uint8Array(await blob.arrayBuffer())
      }
      const {zipSync}=await import('fflate')
      if(!controller.signal.aborted)download(new Blob([Uint8Array.from(zipSync(files,{level:0}))],{type:'application/zip'}),w.story.title+' · 朗读.zip')
    }catch(e){if(!controller.signal.aborted)w.fail(e)}
    finally{setProgress(0);current.current=null}
  }
  return <div className="settings-pane stack">
    <h3>语音朗读</h3>
    <Field label="语音来源"><Select label="语音来源" value={p.voiceSource} disabled={!!progress} options={[['local','浏览器语音'],['v1','NovelAI V1'],['v2','NovelAI V2']]} onChange={v=>w.preferences({voiceSource:v as Preferences['voiceSource']})}/></Field>
    {local?<Field label="声音"><Select label="声音" value={p.voice} options={[['','根据语言自动选择'],...voices.map(v=>[v.voiceURI,v.name+' · '+v.lang] as [string,string])]} onChange={voice=>w.preferences({voice})}/></Field>:<>
      <Field label="声音种子" help="远程语音会把朗读文本发给当前 API 的 /ai/generate-voice。部分服务仅支持小说生成。">
        <div className="row">
          <input aria-label="声音种子" value={p.voiceSeed} disabled={!!progress} maxLength={512} onChange={e=>w.preferences({voiceSeed:e.target.value})}/>
          <IconButton icon={Dice5} label="随机声音" disabled={!!progress} onClick={()=>w.preferences({voiceSeed:uid().slice(0,8)})}/>
          <IconButton icon={Heart} label={favorite?'取消收藏声音':'收藏声音'} active={favorite} disabled={!p.voiceSeed.trim()} onClick={()=>w.preferences({voiceFavorites:favorite?p.voiceFavorites.filter(x=>x!==p.voiceSeed):[p.voiceSeed,...p.voiceFavorites]})}/>
        </div>
        <div className="chips wrap">{seeds.map(s=><button disabled={!!progress} key={s} title={s} aria-pressed={s===p.voiceSeed} onClick={()=>w.preferences({voiceSeed:s})}>{p.voiceFavorites.includes(s)?'♡ ':''}{s.length>18?s.slice(0,16)+'…':s}</button>)}</div>
      </Field>
      {p.voiceSource==='v2'&&<small className="wrap">V2 支持混合声音，例如 <code>seedmix:Kayra+Clio-Calliope</code>。在末尾添加 <code>|style:Aini|intonation:Clio|cadence:Kayra</code> 可分别指定音色、语调和节奏。</small>}
    </>}
    <Slider label="语速" min={.5} max={2} step={.1} value={p.voiceSpeed} onChange={voiceSpeed=>w.preferences({voiceSpeed})}/>
    {local&&<Slider label="音调" min={0} max={2} step={.1} value={p.voicePitch} onChange={voicePitch=>w.preferences({voicePitch})}/>}
    <Field label="朗读内容" aside={<button className="text-action" disabled={!!progress} onClick={()=>setSample(w.text)}>使用全文</button>}>
      <textarea aria-label="朗读内容" rows={4} disabled={!!progress} value={sample} onChange={e=>setSample(e.target.value)}/>
      {!local&&parts.length>0&&<small>每次试听或下载将请求 {parts.length} 段语音。{parts.length>1?'分段音频会打包为 ZIP。':''}</small>}
    </Field>
    <div className="row wrap">
      <Button icon={w.state.speech?Square:AudioLines} variant="primary" disabled={!!progress||(!w.state.speech&&!parts.length)} onClick={()=>w.speak?.(sample)}>{w.state.speech?'停止朗读':'试听'}</Button>
      {!local&&(progress?<Button icon={Square} onClick={()=>current.current?.abort()}>停止下载 {progress} / {parts.length}</Button>
        :<Button icon={Download} disabled={!parts.length||w.state.speech} onClick={()=>void save()}>下载语音</Button>)}
    </div>
    <hr/>
    <Toggle label="朗读底部输入框提交的内容" value={p.speakInput} onChange={speakInput=>w.preferences({speakInput})}/>
    <Toggle label="朗读每次续写" value={p.autoSpeak} onChange={autoSpeak=>w.preferences({autoSpeak})}/>
    <Toggle label="朗读读者点评" value={p.speakComment} onChange={speakComment=>w.preferences({speakComment})}/>
  </div>
}
