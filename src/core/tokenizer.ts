import { gunzipSync, strFromU8 } from 'fflate'
import type { Vocabulary } from './types'
import { base64ToBytes, bytesToBase64 } from './utils'

interface Dictionary { tokens:string[]; specialTokens:string[]; split:string; order:number[] }
export interface Tokenizer {
  encode(text:string): number[]
  decode(ids:number[]): string
  boundaries(ids:number[]): number[]
  size: number
}
const utf8 = new TextEncoder()
const decoder = new TextDecoder('utf-8',{ignoreBOM:true})
const toGlyph:string[] = []
const toByte=new Map<string,number>()
let unused=256
for(let b=0;b<256;b++){
  const glyph=String.fromCodePoint(b>=33&&b<=126 || b>=161&&b<=172 || b>=174?b:unused++)
  toGlyph[b]=glyph
  toByte.set(glyph,b)
}

// Each live symbol points to the next one. Only the two pairs touching a
// merged symbol have to be rescored, even in uninterrupted CJK passages.
function merge(symbols:string[],rank:Map<string,number>) {
  if(symbols.length<2) return symbols
  const next=Int32Array.from(symbols,(_,i)=>i+1)
  const prev=Int32Array.from(symbols,(_,i)=>i-1)
  type Pair = { pos:number; key:number; end:number; value:string }
  const heap:Pair[]=[]
  const score=(pos:number)=>{
    if(pos<0 || next[pos]>=symbols.length) return
    const end=next[pos],value=symbols[pos]+symbols[end]
    const priority=rank.get(value)
    if(priority===undefined)return
    const item={pos,key:priority*symbols.length+pos,end,value}
    let i=heap.length
    while(i>0 && heap[(i-1)>>1].key>item.key){
      heap[i]=heap[(i-1)>>1]
      i=(i-1)>>1
    }
    heap[i]=item
  }
  for(let i=0;i<symbols.length-1;i++) score(i)
  while(heap.length){
    const {pos,end,value}=heap[0]
    const last=heap.pop()!
    if(heap.length){
      let i=0
      while(i*2+1<heap.length){
        let child=i*2+1
        if(child+1<heap.length&&heap[child+1].key<heap[child].key)child++
        if(last.key<=heap[child].key)break
        heap[i]=heap[child]
        i=child
      }
      heap[i]=last
    }
    if(next[pos]!==end || next[end]<0 || symbols[pos]+symbols[end]!==value)continue
    symbols[pos]=value
    next[pos]=next[end]
    if(next[pos]<symbols.length)prev[next[pos]]=pos
    next[end]=-1
    score(prev[pos])
    score(pos)
  }
  const result:string[]=[]
  for(let pos=0;pos<symbols.length;pos=next[pos])result.push(symbols[pos])
  return result
}

export function tokenizerFromBytes(bytes:Uint8Array,kind:Vocabulary):Tokenizer {
  const {tokens,order,split,specialTokens}=JSON.parse(strFromU8(gunzipSync(bytes))) as Dictionary
  const vocab=new Map<string,number>()
  tokens.forEach((s,id)=>vocab.set(s,id))
  const rank=new Map<string,number>()
  order.forEach((id,i)=>rank.set(tokens[id],i))
  const specials=new RegExp('('+specialTokens.filter(Boolean).sort((a,b)=>b.length-a.length)
    .map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')+')','gu')
  const pieces=new RegExp(split,'gu')
  const cache=new Map<string,number[]>()
  const nerd=kind==='nerd'||kind==='clio'
  const byteIds=toGlyph.map((_,b)=>vocab.get('0x'+b.toString(16).padStart(2,'0'))!)
  function encodeWord(word:string){
    const prior=cache.get(word)
    if(prior) return prior
    const glyphs=nerd?word:Array.from(utf8.encode(word),b=>toGlyph[b]).join('')
    const direct=vocab.get(glyphs)
    if(direct!==undefined) return [direct]
    const result:number[]=[]
    for(const part of merge([...glyphs],rank)){
      const id=vocab.get(part)
      if(id!=null) result.push(id)
      else for(const b of utf8.encode(part)) result.push(byteIds[b])
    }
    if(word.length<256){
      if(cache.size>12000)cache.clear()
      cache.set(word,result)
    }
    return result
  }
  function appendBytes(id:number,bytes:number[]){
    const s=tokens[id]
    if(s==null)throw new Error('服务返回的 Token 不属于当前模型词表')
    if(nerd){
      if(/^0x[\da-f]{2}$/i.test(s))bytes.push(Number.parseInt(s,16))
      else bytes.push(...utf8.encode(s))
    }else{
      for(const c of s){
        const b=toByte.get(c)
        if(b===undefined)bytes.push(...utf8.encode(c))
        else bytes.push(b)
      }
    }
  }
  return {
    size:tokens.length,
    encode(text){
      const out:number[]=[]
      const chunks=specialTokens.length?text.split(specials):[text]
      for(let i=0;i<chunks.length;i++){
        if(i%2){ out.push(vocab.get(chunks[i])!);continue }
        for(const match of chunks[i].matchAll(pieces)){
          for(const id of encodeWord(match[0])) out.push(id)
        }
      }
      return out
    },
    decode(ids){
      const bytes:number[]=[]
      for(const id of ids)appendBytes(id,bytes)
      return decoder.decode(Uint8Array.from(bytes))
    },
    boundaries(ids){
      // Count complete UTF-8 code points as UTF-16 editor offsets. Some CJK
      // and emoji code points span several model tokens.
      const offsets=[0],bytes:number[]=[]
      let pos=0,pending=0
      for(const id of ids){
        bytes.length=0
        appendBytes(id,bytes)
        for(const b of bytes){
          if(b<128){pos++;pending=0}
          else if(b>=192){pending=b>=240?3:b>=224?2:1;if(pending===3)pos++}
          else if(pending>0&&--pending===0)pos++
        }
        if(!pending&&pos>offsets.at(-1)!)offsets.push(pos)
      }
      return offsets
    },
  }
}
const tokenWidth=(vocab:Vocabulary)=>vocab==='glm'||vocab==='llama'?4:2
export function packTokens(ids:number[],vocab:Vocabulary) {
  const width=tokenWidth(vocab)
  const bytes=new Uint8Array(ids.length*width),view=new DataView(bytes.buffer)
  ids.forEach((id,i)=>width===2?view.setUint16(i*width,id,true):view.setUint32(i*width,id,true))
  return bytesToBase64(bytes)
}
export function unpackTokens(input:string,vocab:Vocabulary) {
  const bytes=base64ToBytes(input)
  const view=new DataView(bytes.buffer),width=tokenWidth(vocab)
  if(bytes.length%width)throw new Error('原生接口返回了不完整的 Token')
  return Array.from({length:bytes.length/width},(_,i)=>width===2?view.getUint16(i*width,true):view.getUint32(i*width,true))
}
