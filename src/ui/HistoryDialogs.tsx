import { useMemo, useState } from 'react'
import { Bookmark, Check, CornerDownRight, Download, GitBranch, History, ListTree, RotateCcw, Search, Trash2 } from 'lucide-react'
import { createDoc, jump, pathTo, plain, prune, resetPrompt, searchPath, storyStep, summarizeChange, trimBranches } from '../core/manuscript'
import { modelName } from '../core/models'
import { characterCount, fmt } from '../core/utils'
import type { Origin, Version } from '../core/types'
import { Button, IconButton, Modal, Tabs, useStudio } from './common'

const sourceNames:Record<Origin,string>={prompt:'起始文本',user:'手动输入',ai:'AI 生成',edit:'修改 AI'}
export function HistoryDialog(){
  const w=useStudio(),doc=w.doc
  const [id,setId]=useState(doc.current),[filter,setFilter]=useState('all'),[query,setQuery]=useState('')
  const active=doc.nodes[id]??doc.nodes[doc.current]
  const preview=useMemo(()=>jump(doc,active.id),[doc,active.id])
  const branch=useMemo(()=>new Set(pathTo(doc).map(v=>v.id)),[doc])
  const nodes=useMemo(()=>searchPath(doc).map(({v,depth})=>({v,depth,snippet:summarizeChange(v)})),[doc])
  const visible=nodes.filter(({v,snippet})=>(filter==='all'||(filter==='bookmark'?v.bookmark:v.kind==='generation'))&&
    (snippet+v.label+(v.bookmark??'')).toLowerCase().includes(query.trim().toLowerCase()))
  const choose=()=>{
    w.setDoc(preview);w.close()
    requestAnimationFrame(()=>w.editor?.select(Math.min(w.text.length,active.changes.at(-1)?.at??0)))
  }
  async function mark(v:Version){
    if(v.bookmark){
      w.setDoc({...doc,nodes:{...doc.nodes,[v.id]:{...v,bookmark:undefined}}})
      return
    }
    const name=await w.ask('为此版本添加书签','可以从书签列表快速回到这个分支。',{label:'书签名',initial:v.label,confirm:'添加'})
    if(name)w.setDoc({...doc,nodes:{...doc.nodes,[v.id]:{...v,bookmark:name}}})
  }
  async function remove(){
    if(branch.has(active.id))return
    if(!await w.ask('删除这个分支？','所选版本和所有后续版本都将被删除。当前正文保持不变。',{danger:true,confirm:'删除分支'}))return
    w.setDoc(prune(doc,active.id));setId(doc.current)
  }
  return <Modal width="wide" title="历史与分支" subtitle={'当前路径上有 '+storyStep(doc)+' 次 AI 生成 · 共 '+nodes.length+' 个版本'} className="history-dialog">
    <div className="split-layout">
      <div className="version-list">
        <Tabs active={filter} items={[['all','全部'],['ai','AI 生成'],['bookmark','书签']]} onChange={setFilter}/>
        <div className="search"><Search size={15}/><input placeholder="搜索历史…" value={query} onChange={e=>setQuery(e.target.value)}/></div>
        <div className="scroll">
          {visible.map(({v,depth,snippet})=><button key={v.id} className={'version-item'+(v.id===active.id?' active':'')}
            style={{paddingLeft:12+Math.min(depth,5)*12}} onClick={()=>setId(v.id)} onDoubleClick={()=>{w.setDoc(jump(doc,v.id));w.close()}}>
            <span className="row"><span className={'node-dot '+(branch.has(v.id)?'on':'')}/>
              {depth>0&&<CornerDownRight size={13}/>}<b>{v.bookmark||v.label}</b>
              {v.bookmark&&<Bookmark size={13} fill="currentColor"/>}
              {v.id===doc.current&&<small>当前</small>}
            </span>
            <span className="ellipsis">{snippet||'故事起点'}</span>
          </button>)}
          {!visible.length&&<div className="empty">没有匹配的版本</div>}
        </div>
      </div>
      <div className="version-preview">
        <div className="row apart"><h3>{active.bookmark||active.label}</h3><IconButton icon={Bookmark} active={!!active.bookmark} label={active.bookmark?'取消书签':'添加书签'} onClick={()=>void mark(active)}/></div>
        <small>{new Date(active.at).toLocaleString('zh-CN')}{active.model?' · '+modelName(active.model):''}</small>
        <div className="sample scroll" key={id}>{plain(preview.runs)||'空白稿件'}</div>
        <div className="row wrap">
          <Button icon={Trash2} variant="ghost" className="danger-text" disabled={branch.has(active.id)||w.busy} onClick={()=>void remove()}>删除分支</Button>
          <span className="grow"/>
          <Button icon={Check} variant="primary" disabled={w.busy} onClick={choose}>{active.id===doc.current?'返回编辑':'切换到此版本'}</Button>
        </div>
      </div>
    </div>
  </Modal>
}
function analyze(text:string){
  const words=new Map<string,number>()
  let total=0
  if('Segmenter' in Intl){
    const segmenter=new Intl.Segmenter('zh-CN',{granularity:'word'})
    for(const s of segmenter.segment(text)){
      if(!s.isWordLike)continue
      total++
      const word=s.segment.toLowerCase()
      if(word.length>=2)words.set(word,(words.get(word)??0)+1)
    }
  }else for(const x of text.match(/[\p{L}\p{N}]+/gu)??[]){total++;words.set(x,(words.get(x)??0)+1)}
  return {total,frequent:[...words].sort((a,b)=>b[1]-a[1]).slice(0,10)}
}
export function Statistics(){
  const w=useStudio(),doc=w.doc,text=w.text
  const stats=useMemo(()=>analyze(text),[text])
  const nodes=Object.values(doc.nodes)
  const sources:Record<Origin,number>={prompt:0,ai:0,user:0,edit:0}
  for(const run of doc.runs)sources[run.origin]+=characterCount(run.text)
  const chars=characterCount(text)
  const items=[
    ['正文字符',chars],['分词字数',stats.total],['段落',text.split(/\n/).filter(s=>s.trim()).length],
    ['句子',text.split(/[。！？.!?…]+/).filter(s=>s.trim()).length],['AI 步数',storyStep(doc)],['文字块',doc.runs.length],
    ['全部版本',nodes.length],['分支终点',nodes.length-new Set(nodes.filter(v=>v.parent).map(v=>v.parent)).size],
  ] as const
  async function alter(kind:'trim'|'flatten'|'reset'){
    const [label,detail]={
      trim:['精简历史','移除当前路径以外的版本，保留本路径的撤销记录。'],
      flatten:['合并为起始稿','移除所有历史和来源标记，当前全文成为新的起始稿。'],
      reset:['恢复开篇','恢复第一次生成前的文本，并移除所有后续历史。'],
    }[kind]
    if(!await w.ask(label+'？',detail+'此操作会清理历史，请先导出备份。',{confirm:label,danger:true}))return
    w.setDoc(kind==='trim'?trimBranches(doc):kind==='flatten'?createDoc(text):resetPrompt(doc))
    w.close();w.notify('已'+label)
  }
  return <Modal title="故事统计" subtitle={w.story.title}>
    <div className="stack">
      <div className="stats-grid">{items.map(([label,v])=><div key={label}><strong>{fmt(v)}</strong><small>{label}</small></div>)}</div>
      <h4>文字来源</h4>
      <div className="origins-bar">{(Object.keys(sources) as Origin[]).map(k=><i key={k} style={{background:'var(--'+k+')',width:100*sources[k]/(chars||1)+'%'}}/>)}</div>
      <div className="row wrap">{(Object.keys(sources) as Origin[]).map(k=><small key={k} style={{color:'var(--'+k+')'}}>{sourceNames[k]} · {fmt(sources[k])}</small>)}</div>
      <h4>常用词</h4>
      <div className="chips">{stats.frequent.map(([key,n])=><span key={key}>{key} × {n}</span>)}</div>
      <hr/>
      <div className="row wrap">
        <Button icon={History} onClick={()=>w.show('history')}>查看历史</Button>
        <Button icon={ListTree} onClick={()=>w.show('outline')}>段落导航</Button>
        <Button icon={Download} onClick={()=>w.show('export')}>导出备份</Button>
      </div>
      <div className="row wrap">
        <Button variant="ghost" icon={GitBranch} disabled={w.busy} onClick={()=>void alter('trim')}>精简历史</Button>
        <Button variant="ghost" disabled={w.busy} onClick={()=>void alter('flatten')}>合并为起始稿</Button>
        <Button variant="ghost" icon={RotateCcw} className="danger-text" disabled={w.busy} onClick={()=>void alter('reset')}>恢复开篇</Button>
      </div>
    </div>
  </Modal>
}
export function Outline(){
  const w=useStudio()
  const [q,setQuery]=useState(''),[chapters,setChapters]=useState(false)
  const text=w.text
  const paragraphs=useMemo(()=>[...text.matchAll(/[^\n]+/g)].map((m,i)=>({
    i:i+1,pos:m.index,line:m[0],chapter:/^\s*(?:#{1,5}\s|第.{1,9}[卷部章节幕回]|序章|尾声|楔子|后记|chapter\s+[.\divx]+)/i.test(m[0]),
  })),[text])
  const list=paragraphs.filter(p=>(!chapters||p.chapter)&&p.line.toLowerCase().includes(q.toLowerCase()))
  const [limit,setLimit]=useState(150)
  return <Modal title="段落导航" subtitle={'共 '+paragraphs.length+' 段'}>
    <div className="stack">
      <div className="search"><Search size={16}/><input data-initial placeholder="筛选章节或段落…" value={q} onChange={e=>setQuery(e.target.value)}/></div>
      <Tabs items={[['all','所有段落'],['chapter','章节标题']]} active={chapters?'chapter':'all'} onChange={id=>setChapters(id==='chapter')}/>
      <div className="stack-sm">
        {!list.length&&<div className="empty">未找到对应段落</div>}
        {list.slice(0,limit).map(p=><button className="outline-row" key={p.i} onClick={()=>{
          w.closeAll();requestAnimationFrame(()=>{w.editor?.focus();w.editor?.select(p.pos)})
        }}><small>{p.i}</small><span className="ellipsis">{p.line}</span></button>)}
        {list.length>limit&&<Button onClick={()=>setLimit(limit+150)}>显示更多</Button>}
      </div>
    </div>
  </Modal>
}
