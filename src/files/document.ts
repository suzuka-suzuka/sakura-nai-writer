import { addExtension, Packr, Unpackr } from 'msgpackr'
import type { Change, Manuscript, Origin, Run, Version } from '../core/types'
import { applyChange, coalesce, createDoc, jump, length, pathTo, plain, run, slice } from '../core/manuscript'
import { asArray, asString, base64ToBytes, bytesToBase64, isRecord } from '../core/utils'

// NovelAI Editor V2 MessagePack extension tags. Read only plain data. There
// are no executable hooks or imported code in this representation.
class DocumentBox { constructor(readonly data:unknown){} }
class HistoryBox extends DocumentBox {}
class NodeBox extends DocumentBox {}
for(const [type,Class] of [[20,DocumentBox],[30,HistoryBox],[31,NodeBox]] as const) {
  addExtension({type,Class,write:(box:DocumentBox)=>box.data,read:(value:unknown)=>value})
}
for(const type of [40,41,42]) addExtension({type,read:(value:unknown)=>value})
const originIds={prompt:10,user:1,ai:2,edit:3}
const fromOrigin=(n:number):Origin=>n===1?'user':n===2?'ai':n===3?'edit':'prompt'
interface Meta { position:number;length:number;data:number }
interface Section { type:number; text:string; meta: Map<number,Meta[]>; source?:number }
type Sections={order:number[];sections:Map<number,Section>}
type DocNode={id:number;parent:number|undefined;children:Set<number>;route?:number;changes:Map<number,unknown>;date:Date;genPosition?:number}
type DocTree={root:number;current:number;nodes:Map<number,DocNode>}

function sectionsOf(runs:Run[]){
  const result:Section[]=[]
  let section:Section
  function start(){
    section={type:1,text:'',meta:new Map([[1,[]],[2,[]]]),source:0}
    result.push(section)
  }
  start()
  for(const r of runs){
    const paragraphs=r.text.split('\n')
    paragraphs.forEach((text,i)=>{
      if(i>0)start()
      if(!text)return
      const span={position:section.text.length,length:text.length}
      section.meta.get(1)!.push({...span,data:originIds[r.origin]})
      for(let bit=0;bit<4;bit++)if(r.style&(1<<bit))section.meta.get(2)!.push({...span,data:bit+1})
      section.text+=text
    })
  }
  return result
}
function sameSection(a:Section,b:Section){
  if(a.text!==b.text||a.source!==b.source)return false
  for(const [kind,items] of a.meta){
    const other=b.meta.get(kind)
    if(!other||other.length!==items.length)return false
    for(let i=0;i<items.length;i++){
      if(items[i].position!==other[i].position||items[i].length!==other[i].length||items[i].data!==other[i].data)return false
    }
  }
  return true
}
function transitions(old:Sections,rs:Run[],allocate:()=>number,edits:Change[]){
  // All edits are relative to their parent version. The common paragraph
  // prefix can be reused without splitting every line for each keystroke.
  const first=edits.reduce((n,c)=>Math.min(n,c.at),Infinity)
  const previous=(i:number)=>old.sections.get(old.order[i])!
  let offset=0,start=0
  while(start<old.order.length-1&&offset+previous(start).text.length<first){
    offset+=previous(start++).text.length+1
  }
  const target=sectionsOf(offset?slice(rs,offset):rs)
  let left=start,endA=old.order.length,endB=start+target.length
  while(left<endA&&left<endB&&sameSection(previous(left),target[left-start]))left++
  while(endA>left&&endB>left&&sameSection(previous(endA-1),target[endB-1-start])){endA--;endB--}
  const changes=new Map<number,unknown>()
  const state:Sections={order:old.order.slice(),sections:new Map(old.sections)}
  for(let i=endA-1;i>=left;i--){
    const id=old.order[i]
    changes.set(id,{type:2,previous:previous(i),after:old.order[i-1]??0})
    state.sections.delete(id)
  }
  const added:number[]=[]
  let after=old.order[left-1]??0
  for(let i=left;i<endB;i++){
    const id=allocate()
    changes.set(id,{type:0,section:target[i-start],after})
    state.sections.set(id,target[i-start])
    added.push(id)
    after=id
  }
  state.order=[...state.order.slice(0,left),...added,...state.order.slice(endA)]
  return {changes,state}
}

export function packDocument(doc:Manuscript){
  let serial=1
  const allocate=()=>serial++
  const root=allocate()
  const nodes=new Map<number,DocNode>()
  const first=pathTo(doc)[0]
  const rootNode:DocNode={id:root,parent:undefined,children:new Set(),changes:new Map(),date:new Date(first.at)}
  nodes.set(root,rootNode)
  const byParent=new Map<string,Version[]>()
  for(const v of Object.values(doc.nodes))if(v.parent){
    if(!byParent.has(v.parent))byParent.set(v.parent,[])
    byParent.get(v.parent)!.push(v)
  }
  let current=root,active:Sections={order:[],sections:new Map()}
  const start=jump(doc,first.id)
  const stack=[{version:first,runs:start.runs,prev:active,parent:rootNode}]
  while(stack.length){
    const {version:v,runs,prev,parent}=stack.pop()!
    const {changes,state}=transitions(prev,runs,allocate,v.changes)
    const id=allocate()
    const node:DocNode={id,parent:parent.id,children:new Set(),changes,date:new Date(v.at),genPosition:v.operation?.from}
    parent.children.add(id)
    if(!v.parent||doc.nodes[v.parent].preferred===v.id)parent.route=id
    nodes.set(id,node)
    if(doc.current===v.id){current=id;active=state}
    for(const child of (byParent.get(v.id)??[]).slice().reverse()){
      const next=child.changes.reduce((rs,c)=>applyChange(rs,c),runs)
      stack.push({version:child,runs:next,prev:state,parent:node})
    }
  }
  const tree=new HistoryBox({root,current,nodes:new Map([...nodes].map(([id,value])=>[id,new NodeBox(value)]))})
  const value=new DocumentBox({...active,history:tree,dirtySections:new Map(),step:pathTo(doc).length})
  return bytesToBase64(new Packr({useRecords:true,moreTypes:true,bundleStrings:true}).pack(value))
}
function toRuns(state:Sections,start=0){
  const out:Run[]=[]
  for(let i=start;i<state.order.length;i++){
    const key=state.order[i]
    const section=state.sections.get(key)
    if(!section||typeof section.text!=='string')continue
    if(i>start)out.push(...run('\n',out.at(-1)?.origin))
    if(section.source===1||section.source===2)out.push(...run('> ','user'))
    if(section.source===10)out.push(...run('{ ','user'))
    const origins=section.meta?.get?.(1)??[]
    const marks=section.meta?.get?.(2)??[]
    const bounds=new Set([0,section.text.length])
    for(const m of [...origins,...marks]){
      bounds.add(m.position)
      bounds.add(m.position+m.length)
    }
    const points=[...bounds].filter(n=>n>=0&&n<=section.text.length).sort((a,b)=>a-b)
    for(let j=1;j<points.length;j++){
      const pos=points[j-1]
      const covers=(m:Meta)=>m.position<=pos&&pos<m.position+m.length
      const origin=fromOrigin(origins.find(covers)?.data??10)
      const style=marks.filter(covers).reduce((n,m)=>m.data>=1&&m.data<=4?n|(1<<(m.data-1)):n,0)
      out.push(...run(section.text.slice(pos,points[j]),origin,style))
    }
    if(section.source===10)out.push(...run(' }','user'))
  }
  return coalesce(out)
}
function modify(section:Section,delta:unknown){
  if(!isRecord(delta))throw new Error('无效的段落修改')
  if(isRecord(delta.to))return delta.to as unknown as Section
  const next=structuredClone(section)
  let pos=0
  for(const part of asArray(delta.parts)){
    if(!isRecord(part))continue
    pos+=Number(part.from)
    const insert=asString(part.insert)
    next.text=next.text.slice(0,pos)+insert+next.text.slice(pos+asString(part.delete).length)
    pos+=insert.length
  }
  if(delta.metas instanceof Map)for(const [key,patches] of delta.metas){
    const items=next.meta.get(key)??[]
    for(const patch of patches){
      const index=patch.index as number
      if(index<0){items.length=Math.min(items.length,-index-1);break}
      if(!items[index])items.push({length:patch.length,position:patch.position,data:patch.data})
      else{
        items[index].length+=patch.length
        items[index].data+=patch.data
        items[index].position+=patch.position
        for(let j=index+1;j<items.length;j++)items[j].position+=patch.length
      }
    }
    next.meta.set(key,items.filter(m=>m.length>0))
  }
  next.source=(section.source??0)+Number(delta.source??0)
  return next
}
function advance(old:Sections,changes:Map<number,unknown>) {
  const next:Sections={order:old.order.slice(),sections:new Map(old.sections)}
  for(const [id,c] of changes){
    if(!isRecord(c))throw new Error('无法读取段落')
    if(c.type===0){
      next.sections.set(id,c.section as Section)
      const pos=c.after==null||c.after===next.order.at(-1)?next.order.length:c.after===0?0:next.order.indexOf(Number(c.after))+1
      next.order.splice(pos,0,id)
    }else if(c.type===1)next.sections.set(id,modify(next.sections.get(id)!,c.diff))
    else if(c.type===2){
      next.sections.delete(id)
      if(id===next.order.at(-1))next.order.pop()
      else next.order=next.order.filter(key=>key!==id)
    }
  }
  return next
}
function minimalChange(a:Run[],b:Run[]):Change{
  let left=0,right=0
  const equal=(a:Run,b:Run)=>a.origin===b.origin&&a.style===b.style&&a.text===b.text
  while(left<a.length&&left<b.length&&equal(a[left],b[left]))left++
  while(right<a.length-left&&right<b.length-left&&equal(a[a.length-1-right],b[b.length-1-right]))right++
  const old=a.slice(left,a.length-right),next=b.slice(left,b.length-right)
  let prefix=0,suffix=0
  if(old.length&&next.length){
    const [x,y]=[old[0],next[0]]
    if(x.origin===y.origin&&x.style===y.style)
      while(prefix<x.text.length&&x.text[prefix]===y.text[prefix])prefix++
    const [u,v]=[old.at(-1)!,next.at(-1)!]
    if(u.origin===v.origin&&u.style===v.style)
      while(suffix<Math.min(u.text.length,v.text.length)&&u.text.at(-suffix-1)===v.text.at(-suffix-1))suffix++
    suffix=Math.min(suffix,length(old)-prefix,length(next)-prefix)
  }
  return {at:length(a.slice(0,left))+prefix,before:slice(old,prefix,length(old)-suffix),after:slice(next,prefix,length(next)-suffix)}
}
function restoreTree(tree:DocTree,runs:Run[]) {
  const nodes:Record<string,Version>={}
  const stack:{id:number;state:Sections;prev:Run[];parent:string|null}[]=[
    {id:tree.root,state:{order:[],sections:new Map()},prev:[],parent:null},
  ]
  let active:Run[]|undefined
  while(stack.length){
    const {id,state,prev,parent}=stack.pop()!
    const node=tree.nodes.get(id)!
    if(nodes[String(id)])throw new Error('历史循环')
    const next=advance(state,node.changes)
    // Include the last unchanged paragraph in the diff so a trailing
    // newline keeps its correct origin on append and deletion.
    let start=0,offset=0
    while(start<Math.min(state.order.length,next.order.length)-1){
      const key=state.order[start]
      if(next.order[start]!==key||node.changes.has(key))break
      const section=state.sections.get(key)!
      if(section.text.includes('\r'))break
      offset+=section.text.length+1+(section.source===10?4:section.source===1||section.source===2?2:0)
      start++
    }
    while(start>0&&!next.sections.get(next.order[start])?.text){
      const section=next.sections.get(next.order[--start])!
      offset-=section.text.length+1+(section.source===10?4:section.source===1||section.source===2?2:0)
    }
    const tail=toRuns(next,start)
    const target=offset?coalesce([...slice(prev,0,offset),...tail]):tail
    const change=minimalChange(offset?slice(prev,offset):prev,tail)
    change.at+=offset
    const generated=node.genPosition!=null||change.after.some(r=>r.origin==='ai')
    const version:Version={
      id:String(id),parent,kind:parent===null?'root':generated?'generation':'import',
      label:parent===null?'初始稿':generated?'AI 续写':'导入的编辑',at:node.date instanceof Date?node.date.getTime():Date.now(),
      changes:parent===null?[]:[change],preferred:node.route==null?undefined:String(node.route),
    }
    if(generated)version.operation={kind:'inline',from:change.at,to:change.at+length(change.before)}
    nodes[version.id]=version
    if(id===tree.current)active=target
    for(const child of node.children)stack.push({id:child,parent:String(id),state:next,prev:target})
  }
  if(!active||plain(active)!==plain(runs))throw new Error('历史末尾和正文不一致')
  const doc={nodes,current:String(tree.current),runs:active}
  const path=pathTo(doc)
  path.slice(1).forEach(v=>{nodes[v.parent!].preferred=v.id})
  return doc
}
export function unpackDocument(data:string,localHistory?:unknown):{doc:Manuscript;warning?:string}{
  const value=new Unpackr({useRecords:true,mapsAsObjects:false}).unpack(base64ToBytes(data)) as Sections & {history?:DocTree;dirtySections?:Map<number,unknown>}
  if(!value||!(value.sections instanceof Map)||!Array.isArray(value.order))throw new Error('无法读取 Editor V2 正文')
  const runs=toRuns(value.dirtySections?.size?advance(value,value.dirtySections):value)
  const local=validateLocalHistory(localHistory,runs)
  if(local)return {doc:local}
  if(value.history?.nodes?.size){
    try{return {doc:restoreTree(value.history,runs)}}
    catch{return {doc:createDoc(runs),warning:'已保留全部当前段落，无法还原部分旧分支'}}
  }
  return {doc:createDoc(runs)}
}
export function readLegacy(data:unknown){
  if(typeof data==='string')return createDoc(data)
  if(!isRecord(data))throw new Error('文件缺少故事正文')
  if(typeof data.text==='string'&&!Array.isArray(data.fragments))return createDoc(data.text)
  if(!Array.isArray(data.fragments))throw new Error('不支持此版本的故事文件')
  return createDoc(data.fragments.flatMap(f=>{
    if(!isRecord(f))return []
    return run(asString(f.data),f.origin==='ai'||f.origin==='edit'||f.origin==='user'?f.origin:'prompt')
  }))
}

export function validateLocalHistory(raw:unknown,expected:Run[]):Manuscript|undefined {
  if(!isRecord(raw)||!isRecord(raw.nodes)||typeof raw.current!=='string'||!Array.isArray(raw.runs))return
  const index=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
  const validRun=(r:unknown):r is Run=>isRecord(r)&&typeof r.text==='string'&&!r.text.includes('\r')&&
    ['prompt','user','edit','ai'].includes(asString(r.origin))&&index(r.style)&&r.style<=15
  const clean=({text,origin,style}:Run)=>({text,origin,style})
  const validChange=(c:unknown):c is Change=>isRecord(c)&&index(c.at)&&Array.isArray(c.before)&&
    Array.isArray(c.after)&&c.before.every(validRun)&&c.after.every(validRun)
  const validId=(id:unknown):id is string=>typeof id==='string'&&/^[\da-f-]{1,48}$/i.test(id)
  if(!raw.runs.every(validRun)||!validId(raw.current))return
  const nodes:Record<string,Version>={}
  let roots=0
  for(const [k,v] of Object.entries(raw.nodes)){
    if(!isRecord(v)||k!==v.id||!validId(k)||!Array.isArray(v.changes)||!v.changes.every(validChange))return
    if(typeof v.label!=='string'||!index(v.at)||v.at>8.64e15||(v.parent!==null&&!validId(v.parent)))return
    if(!['root','edit','format','input','generation','alternative','import'].includes(asString(v.kind)))return
    if(v.parent===null){if(v.kind!=='root'||v.changes.length||++roots>1)return}
    else if(v.kind==='root')return
    if(v.preferred!=null&&!validId(v.preferred))return
    if(v.model!=null&&typeof v.model!=='string'||v.bookmark!=null&&typeof v.bookmark!=='string')return
    const node:Version={id:k,parent:v.parent,label:v.label,at:v.at,kind:v.kind as Version['kind'],
      changes:v.changes.map(c=>({at:c.at,before:c.before.map(clean),after:c.after.map(clean)})),
      preferred:v.preferred??undefined,model:v.model??undefined,bookmark:v.bookmark??undefined}
    const op=v.operation
    if(op!=null){
      if(!isRecord(op)||!index(op.from)||!index(op.to)||op.from>op.to||!v.changes.length||
        !['continue','inline','instruct','rewrite','transform','expand','condense','custom'].includes(asString(op.kind)))return
      if(op.strength!=null&&typeof op.strength!=='number'||op.instruction!=null&&typeof op.instruction!=='string')return
      node.operation={kind:op.kind as NonNullable<Version['operation']>['kind'],from:op.from,to:op.to,
        strength:op.strength??undefined,instruction:op.instruction??undefined}
    }
    nodes[k]=node
  }
  const doc={nodes,runs:raw.runs.map(clean),current:raw.current}
  if(roots!==1||!Object.hasOwn(nodes,doc.current)||plain(doc.runs)!==plain(expected))return
  const visited=new Set<string>()
  for(const node of Object.values(nodes)){
    if(node.parent!==null&&!Object.hasOwn(nodes,node.parent))return
    if(node.preferred&&nodes[node.preferred]?.parent!==node.id)return
    const inPath=new Set<string>()
    let v:Version|undefined=node
    while(v&&!visited.has(v.id)){
      if(inPath.has(v.id))return
      inPath.add(v.id)
      v=v.parent?nodes[v.parent]:undefined
    }
    for(const k of inPath)visited.add(k)
  }
  return doc
}
