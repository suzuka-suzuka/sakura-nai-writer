import type { Work, Reply, Tokens } from './engine'
import { tokenizerFromBytes, type Tokenizer } from './tokenizer'
import type { Vocabulary } from './types'
import { vocabulary } from './models'
import { prepare } from './request'
import { generate } from './transport'
import { errorText } from './utils'

let current:{ kind:Vocabulary; tokenizer:Promise<Tokenizer> }|undefined
const running=new Map<string,AbortController>()
async function loadVocabulary(kind:Vocabulary) {
  // Vite serves the worker from src/core in dev and assets in production.
  // Resolve the dictionaries relative to that URL for subpath deployments.
  const url=new URL((import.meta.env.DEV?'../../':'../')+'tokenizers/'+kind+'.bin',self.location.href)
  const res=await fetch(url)
  if(!res.ok)throw new Error('本地模型词表加载失败')
  return tokenizerFromBytes(new Uint8Array(await res.arrayBuffer()),kind)
}
function getTokenizer(kind:Vocabulary) {
  if(current?.kind!==kind){
    current={kind,tokenizer:loadVocabulary(kind).catch(e=>{
      if(current?.kind===kind)current=undefined
      throw e
    })}
  }
  return current.tokenizer
}
type WithoutId<T> = T extends {id:string}?Omit<T,'id'>:never
self.onmessage=async (event:MessageEvent<{id:string;work:Work}>)=>{
  const {id,work}=event.data
  const send=(message:WithoutId<Reply>)=>self.postMessage({id,...message})
  if(work.type==='abort'){running.get(id)?.abort();return}
  const controller=new AbortController()
  running.set(id,controller)
  try{
    if(work.type==='tokenize'){
      const tok=await getTokenizer(work.vocab)
      const encodings=work.strings.map(s=>tok.encode(s))
      const ids=work.ids??(work.details?encodings[0]:[])??[]
      const result:Tokens={counts:encodings.map(a=>a.length),ids,
        pieces:ids.slice(0,3000).map(id=>tok.decode([id])),decoded:tok.decode(ids)}
      send({type:'result',result})
      return
    }
    const tok=await getTokenizer(vocabulary(work.input.settings.model))
    const plan=prepare(work.input,work.endpoint,work.options,tok)
    if(work.type==='preview'){send({type:'result',result:plan});return}
    if(controller.signal.aborted)return
    send({type:'plan',plan})
    const result=await generate(work.endpoint,plan,tok,work.options,controller.signal,text=>send({type:'progress',text}))
    send({type:'result',result})
  }catch(e){
    if(!controller.signal.aborted)send({type:'error',error:errorText(e)})
  }finally{running.delete(id)}
}
