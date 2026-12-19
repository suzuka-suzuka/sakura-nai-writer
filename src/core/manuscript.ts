import type { Change, Manuscript, Origin, Probability, Run, SelectionRange, Version } from './types'
import { clamp, normalize, uid } from './utils'

export const styles = { bold:1, italic:2, underline:4, strike:8 }
// Allow editing a probability only where the returned token exactly matches
// its generated span. Trimmed output and incomplete UTF-8 must not shift edits.
export function probabilityRanges(doc:Manuscript,last?:{node?:string;probabilities:Probability[]}) {
  const ranges=new Map<number,SelectionRange>()
  if(!last||doc.current!==last.node)return ranges
  const c=doc.nodes[doc.current]?.changes[0]
  if(!c)return ranges
  const text=plain(c.after)
  let pos=0
  for(const [index,p] of last.probabilities.entries()){
    if(!p.text||p.text.includes('\uFFFD')||!text.startsWith(p.text,pos))break
    ranges.set(index,{from:c.at+pos,to:c.at+pos+p.text.length})
    pos+=p.text.length
  }
  return ranges
}
export const plain = (runs: Run[]) => runs.map(r=>r.text).join('')
export const length = (runs: Run[]) => runs.reduce((n,r)=>n+r.text.length,0)
export function run(text:string, origin:Origin='prompt',style=0): Run[] {
  return text?[{text:normalize(text),origin,style}]:[]
}
export function coalesce(runs:Run[]) {
  const out:Run[]=[]
  for (const r of runs){
    if (!r.text) continue
    const last=out.at(-1)
    if(last && last.origin===r.origin && last.style===r.style) out[out.length-1]={...last,text:last.text+r.text}
    else out.push(r)
  }
  return out
}
export function slice(runs: Run[], from:number, to=Infinity):Run[] {
  let pos=0
  const result:Run[]=[]
  for(const r of runs){
    const end=pos+r.text.length
    if(pos>=to) break
    if(end>from){
      const text=r.text.slice(Math.max(0,from-pos),Math.min(r.text.length,to-pos))
      if(text) result.push(text===r.text?r:{...r,text})
    }
    pos=end
  }
  return result
}
export function createDoc(initial:string|Run[]=''):Manuscript {
  const id=uid()
  const root:Version={id,parent:null,kind:'root',at:Date.now(),label:'初始稿',changes:[]}
  return {runs:typeof initial==='string'?run(initial):coalesce(initial),nodes:{[id]:root},current:id}
}
export function pathTo(doc:Manuscript, target=doc.current) {
  const path:Version[]=[]
  const seen=new Set<string>()
  let v:Version|undefined=doc.nodes[target]
  while(v){
    if (seen.has(v.id)) throw new Error('故事历史出现循环')
    path.push(v)
    seen.add(v.id)
    v=v.parent?doc.nodes[v.parent]:undefined
  }
  return path.reverse()
}
export function storyStep(doc:Manuscript) {
  return pathTo(doc).reduce((n,v)=>n+Number(v.kind==='generation'),0)
}
export const children = (doc:Manuscript,id:string) => Object.values(doc.nodes).filter(v=>v.parent===id)
export function change(runs:Run[], from:number,to:number, after:Run[]):Change {
  const at=clamp(from,0,length(runs))
  return {at,before:slice(runs,at,Math.max(at,to)),after}
}
export function applyChange(runs:Run[], c:Change, reverse=false){
  const [remove,add]=reverse?[c.after,c.before]:[c.before,c.after]
  return coalesce([...slice(runs,0,c.at),...add,...slice(runs,c.at+length(remove))])
}
export function editChange(runs:Run[],from:number,to:number,text:string,initial:boolean,style?:number) {
  const replaced=slice(runs,from,to)
  const adjacent=slice(runs,Math.max(0,from-1),from+1)
  const insideAI=adjacent.some(r=>r.origin==='ai'||r.origin==='edit') && from>0 && from<length(runs)
  const edited=replaced.some(r=>r.origin==='ai'||r.origin==='edit') || (from===to&&insideAI)
  return change(runs,from,to,run(text,initial?'prompt':edited?'edit':'user', style ?? replaced[0]?.style ?? adjacent[0]?.style ?? 0))
}
type NewVersion = Pick<Version,'kind'|'label'> & Partial<Pick<Version,'operation'|'model'|'at'|'bookmark'>>
export function commit(doc:Manuscript,changes:Change[],options:NewVersion,merge=false):Manuscript {
  if (!changes.length) return doc
  const runs=changes.reduce((prev,c)=>applyChange(prev,c),doc.runs)
  const at=options.at??Date.now(), cur=doc.nodes[doc.current]
  const prev=cur.changes.at(-1)
  if(merge && options.kind==='edit' && cur.kind==='edit' && !cur.preferred && !cur.bookmark && prev &&
    at-cur.at<1500 && cur.changes.length<160 && Math.abs(changes[0].at-prev.at-length(prev.after))<3){
    const next={...cur,at,changes:cur.changes.concat(changes)}
    return {runs,current:cur.id,nodes:{...doc.nodes,[cur.id]:next}}
  }
  const id=uid()
  const version:Version={...options,id,parent:cur.id,changes,at}
  return {runs,current:id,nodes:{...doc.nodes,[cur.id]:{...cur,preferred:id},[id]:version}}
}
export function replace(doc:Manuscript, range:SelectionRange, after:Run[], options: NewVersion) {
  return commit(doc,[change(doc.runs,range.from,range.to,after)],options)
}
export function format(doc:Manuscript,range:SelectionRange,mask:number) {
  const selected=slice(doc.runs,range.from,range.to)
  if(!selected.length) return doc
  const remove=selected.every(r=>(r.style&mask)!==0)
  const edited=selected.map(r=>({...r,style:mask===0?0:remove?r.style&~mask:r.style|mask}))
  return replace(doc,range,edited,{kind:'format',label:'调整格式'})
}
// Walk back to the last shared ancestor, then replay the selected branch.
// Edits store only the affected spans. An undo never overwrites another branch.
export function jump(doc:Manuscript,target:string):Manuscript {
  if(!Object.hasOwn(doc.nodes,target)||target===doc.current) return doc
  const current=pathTo(doc), next=pathTo(doc,target)
  let common=0
  while(common<Math.min(current.length,next.length) && current[common].id===next[common].id) common++
  if (!common) throw new Error('分支缺少共同起点')
  let runs=doc.runs
  const nodes={...doc.nodes}
  for(let i=current.length-1;i>=common;i--){
    const v=current[i]
    for (let j=v.changes.length-1;j>=0;j--) runs=applyChange(runs,v.changes[j],true)
    nodes[current[i-1].id]={...nodes[current[i-1].id],preferred:v.id}
  }
  for(let i=common;i<next.length;i++){
    const v=next[i]
    for(const c of v.changes) runs=applyChange(runs,c)
    nodes[next[i-1].id]={...nodes[next[i-1].id],preferred:v.id}
  }
  return {runs,current:target,nodes}
}
export const undo = (doc:Manuscript) => jump(doc,doc.nodes[doc.current].parent??doc.current)
export const redo = (doc:Manuscript) => jump(doc,doc.nodes[doc.current].preferred??doc.current)
export function trimBranches(doc:Manuscript):Manuscript {
  const nodes:Manuscript['nodes']={}
  const path=pathTo(doc)
  path.forEach((v,i)=>{nodes[v.id]={...v,preferred:path[i+1]?.id}})
  return {...doc,nodes}
}
export function prune(doc:Manuscript,target:string) {
  if(pathTo(doc).some(v=>v.id===target)) return doc
  const nodes={...doc.nodes}
  const byParent=new Map<string,string[]>()
  for(const v of Object.values(nodes)) if(v.parent) {
    if(!byParent.has(v.parent)) byParent.set(v.parent,[])
    byParent.get(v.parent)!.push(v.id)
  }
  const stack=[target]
  while(stack.length){
    const id=stack.pop()!
    stack.push(...(byParent.get(id)??[]))
    const parent=nodes[id]?.parent
    if(parent&&nodes[parent]?.preferred===id) nodes[parent]={...nodes[parent],preferred:byParent.get(parent)?.find(x=>x!==id)}
    delete nodes[id]
  }
  return {...doc,nodes}
}
export function resetPrompt(doc:Manuscript) {
  const first=pathTo(doc).find(v=>v.kind==='generation')
  return createDoc(plain(first?.parent?jump(doc,first.parent).runs:doc.runs))
}
export function summarizeChange(v:Version) {
  const added=v.changes.map(c=>plain(c.after)).join('')
  return (added||v.changes.map(c=>plain(c.before)).join('')).replace(/\s+/g,' ').trim().slice(0,140)
}
export function searchPath(doc:Manuscript) {
  const order: {v:Version;depth:number}[]=[]
  const map=new Map<string|null,Version[]>()
  for(const v of Object.values(doc.nodes)){
    if(!map.has(v.parent)) map.set(v.parent,[])
    map.get(v.parent)!.push(v)
  }
  const stack=(map.get(null)??[]).map(v=>({v,depth:0}))
  while(stack.length){
    const item=stack.pop()!
    order.push(item)
    const kids=map.get(item.v.id)??[]
    kids.slice().reverse().forEach(v=>stack.push({v,depth:item.depth+Number(kids.length>1)}))
  }
  return order
}
