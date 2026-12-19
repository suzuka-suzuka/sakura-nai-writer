import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { Library, Shelf, Story } from '../core/types'
import { asArray, asString, base64ToBytes, bytesToBase64, isRecord, uid } from '../core/utils'
import { createStory } from '../core/story'
import { exportPreset, parsePreset, parseStory, storyFile, type Imported } from './formats'
import { exportScripts, parseScript, type UserScript } from '../scripts/model'

export const MAX_FILE=64*1024*1024
export const readFile=async (file:File) => {
  if(file.size>MAX_FILE)throw new Error('单个文件超过 64 MB，请拆分后再导入')
  return new Uint8Array(await file.arrayBuffer())
}
export function backupZip(stories:Story[],library:Library,scripts:UserScript[]=[]) {
  const contents:Record<string,Uint8Array>={}
  const entries=stories.map((s,i)=>{
    const file='stories/'+(i+1)+'.story'
    contents[file]=strToU8(JSON.stringify(storyFile(s)))
    return {file,shelf:s.shelf,deleted:s.deleted,updated:s.updated}
  })
  contents['library.json']=strToU8(JSON.stringify({version:1,shelves:library.shelves,presets:library.presets.map(exportPreset),scripts:exportScripts(scripts),entries}))
  return zipSync(contents,{level:5})
}
export function parseBackup(bytes:Uint8Array) {
  let count=0,total=0
  const contents=unzipSync(bytes,{filter: f=>{
    if(!/\.(story|txt|scenario|json)$/i.test(f.name)||f.name.startsWith('__MACOSX/'))return false
    total+=f.originalSize
    if(++count>5000||total>256*1024*1024||f.originalSize>MAX_FILE)throw new Error('压缩文件过大，请分批导入')
    return true
  }})
  const index:unknown=contents['library.json']?JSON.parse(strFromU8(contents['library.json'])):{}
  const manifest=isRecord(index)?index:{}
  const names=new Map<string,string>()
  const source=asArray(manifest.shelves).filter(isRecord)
  for(const c of source)names.set(asString(c.id),uid())
  const shelves:Shelf[]=source.map(c=>({id:names.get(asString(c.id))!,name:asString(c.name),parent:names.get(asString(c.parent))??''}))
  const byName=new Map(asArray(manifest.entries).filter(isRecord).map(v=>[v.file,v]))
  const presetRecords=asArray(manifest.presets).filter(isRecord)
  const presets=presetRecords.map(p=>parsePreset(p,'glm-4-6'))
  const presetIds=new Map(presetRecords.map((p,i)=>[asString(p.id),presets[i].id]))
  const stories:Story[]=[]
  const warnings:string[]=[]
  const scripts:UserScript[]=[]
  for(const item of asArray(manifest.scripts).slice(0,100)){
    try{scripts.push(parseScript(item))}catch{warnings.push('一个全局脚本未能导入')}
  }
  if(scripts.length)warnings.push('全局脚本已停用')
  for(const [name,content] of Object.entries(contents)){
    if(name==='library.json')continue
    try{
      const {story,warning}=parseTextFile(strFromU8(content),name)
      if(warning)warnings.push(name+' · '+warning)
      const ref=byName.get(name)
      if(ref){
        story.shelf=names.get(asString(ref.shelf))??''
        if(typeof ref.deleted==='number')story.deleted=ref.deleted
        if(typeof ref.updated==='number')story.updated=ref.updated
      }
      for(const saved of [story.settings,...Object.values(story.settings.modelPresets)]){
        if(saved.preset)saved.preset=presetIds.get(saved.preset)??saved.preset
        if(saved.basePreset)saved.basePreset=presetIds.get(saved.basePreset)??saved.basePreset
      }
      stories.push(story)
    }catch{ warnings.push(name+' 未能导入') }
  }
  if(!stories.length&&!shelves.length&&!presets.length&&!scripts.length)throw new Error('压缩包里没有可导入的故事')
  return {stories,shelves,presets,scripts,warnings}
}
export function parseTextFile(text:string,name:string):Imported {
  const title=name.split(/[/\\]/).pop()!.replace(/\.\w+$/,'')
  const data=text.replace(/^\uFEFF/,'')
  if(/\.(txt|md)$/i.test(name))return {story:createStory(title,data),placeholders:[]}
  return parseStory(JSON.parse(data),title)
}
function assertPng(bytes:Uint8Array) {
  if(bytes.length<32||![137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n))throw new Error('无效的 PNG 文件')
}
function* chunks(bytes:Uint8Array){
  assertPng(bytes)
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  for(let start=8;start+12<=bytes.length;){
    const length=view.getUint32(start)
    const end=start+12+length
    if(end>bytes.length)throw new Error('PNG 数据不完整')
    const type=strFromU8(bytes.subarray(start+4,start+8))
    yield {type,start,end,data:bytes.subarray(start+8,end-4)}
    if(type==='IEND')return
    start=end
  }
}
function crc32(input:Uint8Array){
  let crc=-1
  for(const b of input){
    crc^=b
    for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
  }
  return (crc^-1)>>>0
}
function textChunk(text:string){
  const data=strToU8('tEXt'+'lorebook\0'+text)
  const chunk=new Uint8Array(data.length+8)
  const view=new DataView(chunk.buffer)
  view.setUint32(0,data.length-4)
  chunk.set(data,4)
  view.setUint32(data.length+4,crc32(data))
  return chunk
}
export function embedBook(bytes:Uint8Array,book:unknown){
  const parts=[bytes.slice(0,8)]
  let inserted=false
  for(const chunk of chunks(bytes)){
    if(['tEXt','iTXt'].includes(chunk.type)&&/lorebook/i.test(strFromU8(chunk.data.slice(0,chunk.data.indexOf(0)))))continue
    if(chunk.type==='IEND'){
      parts.push(textChunk(bytesToBase64(strToU8(JSON.stringify(book)))))
      inserted=true
    }
    parts.push(bytes.slice(chunk.start,chunk.end))
  }
  if(!inserted)throw new Error('PNG 缺少结束标记')
  const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0))
  let i=0
  for(const part of parts){out.set(part,i);i+=part.length}
  return out
}
export function extractBook(bytes:Uint8Array):unknown {
  for(const chunk of chunks(bytes)){
    if(!['tEXt','iTXt'].includes(chunk.type))continue
    const pos=chunk.data.indexOf(0)
    if(pos<0)continue
    const value=strFromU8(chunk.data.subarray(pos+1)).replace(/^\0+/,'').trim()
    for(const raw of [value,value.replace(/^data:.*?;base64,/,'')]){
      try{
        const data=JSON.parse(raw.startsWith('{')?raw:strFromU8(base64ToBytes(raw)))
        if(isRecord(data)&&(data.entries||data.lorebook))return data
      }catch{ /* Other PNG comments belong to the image. */ }
    }
  }
  throw new Error('这张图片中没有可识别的设定集')
}
