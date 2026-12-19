import { request } from './transport'
import type { Endpoint, Preferences } from './types'

export function speechParts(text:string,limit=320) {
  // Group adjacent sentences into a single request. Length is measured in
  // Unicode code points, so neither an emoji nor a surrogate pair is split.
  const out:string[]=[]
  let current='',size=0
  const push=()=>{
    if(current.trim())out.push(current)
    current=''
    size=0
  }
  for(const phrase of text.matchAll(/[^。！？!?\n]+[。！？!?\n]*|[。！？!?\n]+/gu)){
    const chars=Array.from(phrase[0])
    if(size+chars.length>limit&&size>0)push()
    for(const char of chars){
      if(size===limit)push()
      current+=char
      size++
    }
  }
  push()
  return out
}
export async function voiceClip(text:string,p:Preferences,endpoint:Endpoint,signal:AbortSignal){
  if(p.voiceSource==='local')throw new Error('浏览器语音不支持下载')
  if(!p.voiceSeed.trim())throw new Error('请填写声音种子')
  const timeout=AbortSignal.timeout(90_000)
  const res=await request(endpoint,'/ai/generate-voice',AbortSignal.any([signal,timeout]),
    {text,version:p.voiceSource,seed:p.voiceSeed.trim(),voice:-1,opus:false},'audio/mpeg')
  if(/json|html/i.test(res.headers.get('Content-Type')||''))throw new Error('此服务没有返回音频文件')
  if(Number(res.headers.get('Content-Length'))>24*1024*1024)throw new Error('语音文件过大')
  const blob=await res.blob()
  if(!blob.size||blob.size>24*1024*1024)throw new Error('语音文件为空或过大')
  return blob
}
