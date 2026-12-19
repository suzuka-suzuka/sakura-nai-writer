import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownWideNarrow, BookMarked, BookOpen, Check, ChevronDown, Copy, Download, Ellipsis, FilePenLine, Folder, FolderPlus, Heart, Import, KeyRound, LibraryBig, PanelLeftClose, Pencil, Plus, Search, Settings2, Sparkles, Trash2, Undo2, X } from 'lucide-react'
import type { Preferences, Shelf, StorySummary } from '../core/types'
import { fmt, relativeTime, uid } from '../core/utils'
import { coverUrl } from '../core/examples'
import { searchManuscripts } from '../core/storage'
import { providerLabels } from '../core/endpoint'
import { Button, chooseStories, IconButton, Select, Toggle, useDismiss, useStudio } from './common'

function SortMenu({close}:{close:()=>void}){
  const w=useStudio(),ref=useDismiss(close)
  return <div ref={ref} className="popover sort-menu">
    <small>排列方式</small>
    {([['updated','最近修改'],['created','创建时间'],['title','故事名称'],['characters','字数最多']] as [Preferences['sort'],string][]).map(([id,name])=>
      <button key={id} onClick={()=>{w.preferences({sort:id});close()}}>{name}{w.prefs.sort===id&&<Check size={15}/>}</button>)}
    <hr/>
    <Toggle label="收藏置顶" value={w.prefs.favoritesFirst} onChange={v=>w.preferences({favoritesFirst:v})}/>
    <Toggle label="紧凑列表" value={w.prefs.compact} onChange={v=>w.preferences({compact:v})}/>
  </div>
}
function EntryMenu({item,close,position}:{item:StorySummary;close:()=>void;position:{x:number;y:number}}){
  const w=useStudio(),ref=useDismiss(close)
  const move=async(id:string)=>{close();await w.changeMeta(item.id,{shelf:id})}
  return <div ref={ref} className="popover entry-menu" style={positionStyle(position,216,item.deleted?105:312)}>
    {item.deleted?<><button onClick={()=>{close();void w.changeMeta(item.id,{deleted:0}).then(()=>w.notify('已恢复故事')).catch(w.fail)}}><Undo2/>恢复故事</button>
      <button className="danger-text" onClick={()=>{close();void w.trash(item.id,true).catch(w.fail)}}><Trash2/>永久删除</button></>:<>
      <button onClick={async()=>{close();if(item.id!==w.story.id)await w.open(item.id);if(item.id===w.story.id)w.show('details')}}><Pencil/>编辑故事信息</button>
      <button onClick={()=>{close();void w.changeMeta(item.id,{favorite:!item.favorite}).catch(w.fail)}}><Heart/>{item.favorite?'取消收藏':'收藏故事'}</button>
      <button onClick={()=>{close();void w.duplicate(item.id).catch(w.fail)}}><Copy/>复制故事</button>
      <button onClick={async()=>{close();if(item.id!==w.story.id)await w.open(item.id);if(item.id===w.story.id)w.show('export')}}><Download/>导出故事</button>
      <hr/>
      <small>移到书架</small>
      <Select label="移到书架" value={item.shelf} options={[['','未归档'],...w.library.shelves.map(s=>[s.id,s.name] as [string,string])]} onChange={id=>void move(id).catch(w.fail)}/>
      <hr/>
      <button className="danger-text" onClick={()=>{close();void w.trash(item.id).catch(w.fail)}}><Trash2/>移到回收站</button>
    </>}
  </div>
}
export const positionStyle=(pos:{x:number;y:number},width:number,height:number)=>({
  left:Math.max(8,Math.min(pos.x,window.innerWidth-width-10)),top:Math.max(8,Math.min(pos.y,window.innerHeight-height-12)),width,
})
function StoryRow({item}:{item:StorySummary}){
  const w=useStudio()
  const active=w.story.id===item.id
  const [menu,setMenu]=useState<{x:number;y:number}>()
  const cover=coverUrl(item.cover)
  const open=(e:React.MouseEvent)=>{e.preventDefault();setMenu({x:e.clientX||28,y:e.clientY||104})}
  return <div className={'story-row'+(active?' active':'')+(menu?' showing-menu':'')} onContextMenu={open}
    onDragStart={e=>e.dataTransfer.setData('application/sakura-story',item.id)} draggable={!item.deleted}>
    <button className="story-main" onClick={e=>item.deleted?open(e):void w.open(item.id).catch(w.fail)} aria-current={active?'page':undefined}>
      {!w.prefs.compact&&(cover?<img alt="" className="book-cover" src={cover} loading="lazy"/>:<span className="empty-cover"><BookOpen size={20}/></span>)}
      <span className="story-caption">
        <span className="story-name">{item.title||'未命名故事'}</span>
        {!w.prefs.compact&&<span className="story-snippet">{item.preview||'还没有正文'}</span>}
        <small>{relativeTime(item.deleted||item.updated)}<i/> {fmt(item.characters)} 字</small>
      </span>
    </button>
    {item.favorite&&!item.deleted&&<Heart className="fav-mark" size={13} fill="currentColor"/>}
    <IconButton label={'管理'+(item.title||'未命名故事')} icon={Ellipsis} size={17} className="story-options" onClick={open}/>
    {menu&&<EntryMenu item={item} position={menu} close={()=>setMenu(undefined)}/>}
  </div>
}
export function shelfPath(s:Shelf,shelves:Shelf[]) {
  const seen=new Set<string>([s.id])
  const labels=[s.name]
  let next=shelves.find(c=>c.id===s.parent)
  while(next&&!seen.has(next.id)){
    labels.unshift(next.name);seen.add(next.id)
    const parent=next.parent
    next=shelves.find(c=>c.id===parent)
  }
  return labels.join(' / ')
}
export function Library({collapse}:{collapse:()=>void}){
  const w=useStudio()
  const [filter,setFilter]=useState('all')
  const [q,setQuery]=useState('')
  const [sort,setSort]=useState(false)
  const [showShelves,setShowShelves]=useState(true)
  const {stories,shelves}=w.library
  const available=stories.filter(s=>!s.deleted)
  const deleted=stories.length-available.length
  const [draggingOver,dragOver]=useState('')
  const activeId=w.story.id
  const previous=useRef(activeId)
  const [hits,setHits]=useState<Set<string>>()
  const term=q.trim().toLowerCase()
  useEffect(()=>{
    if(previous.current===activeId)return
    previous.current=activeId
    const current=stories.find(s=>s.id===activeId)
    if(filter==='trash'||filter==='fav'&&!current?.favorite||
      !['all','fav','trash'].includes(filter)&&filter!==current?.shelf)setFilter('all')
    if(term&&![w.story.title,w.story.description,w.text].some(v=>v.toLowerCase().includes(term)))setQuery('')
  },[activeId,filter,term,stories,w])
  useEffect(()=>{
    setHits(undefined)
    if(!term||!w.state.persistent)return
    const controller=new AbortController()
    const timer=setTimeout(()=>void searchManuscripts(term,controller.signal).then(ids=>{
      if(!controller.signal.aborted)setHits(ids)
    }).catch(()=>{if(!controller.signal.aborted)setHits(new Set())}),220)
    return ()=>{clearTimeout(timer);controller.abort()}
  },[term,stories,w.state.persistent])
  useEffect(()=>{if(!['all','fav','trash'].includes(filter)&&!shelves.some(s=>s.id===filter))setFilter('all')},[shelves,filter])
  const results=useMemo(()=>{
    const prefs=w.prefs
    return stories.filter(s=>filter==='trash'?!!s.deleted:!s.deleted&&(filter==='all'||(filter==='fav'?s.favorite:s.shelf===filter)))
      .filter(s=>!term||hits?.has(s.id)||[s.title,s.description,s.preview].some(text=>text.toLowerCase().includes(term)))
      .sort((a,b)=>(prefs.favoritesFirst?+b.favorite-+a.favorite:0)||
        (prefs.sort==='title'?a.title.localeCompare(b.title,'zh-CN'):b[prefs.sort]-a[prefs.sort]))
  },[filter,term,stories,w.prefs,hits])
  async function addShelf(){
    const name=await w.ask('新建书架','输入书架名称，用来归类故事。',{label:'书架名称',initial:'',confirm:'创建'})
    if(!name)return
    const s={id:uid(),name,parent:''}
    await w.shelves([...shelves,s])
    setFilter(s.id);setShowShelves(true)
  }
  function filterRow(id:string,name:string,count:number,icon:typeof Folder) {
    const Icon=icon
    return <button type="button" key={id} className={'filter-row'+(filter===id?' active':'')+(draggingOver===id?' dropping':'')}
      onClick={()=>setFilter(id)} onDragOver={e=>{if(e.dataTransfer.types.includes('application/sakura-story')){e.preventDefault();dragOver(id)}}}
      onDragLeave={()=>dragOver('')}
      onDrop={e=>{
        dragOver('');e.preventDefault()
        const story=e.dataTransfer.getData('application/sakura-story')
        if(!story)return
        if(id==='trash')void w.trash(story).catch(w.fail)
        else void w.changeMeta(story,id==='fav'?{favorite:true}:{shelf:id==='all'?'':id}).catch(w.fail)
      }}>
      <Icon size={17}/><span>{name}</span><small>{count}</small>
    </button>
  }
  return <>
    <div className="brand bar">
      <button className="wordmark" title="关于 Sakura Writer" onClick={()=>w.show('help')}>
        <img src="./sakura.svg" alt=""/><strong>Sakura <em>Writer</em></strong>
      </button>
      <IconButton icon={PanelLeftClose} label="收起书库" onClick={collapse}/>
    </div>
    <div className="library-scroll scroll">
      <div className="library-top">
        <div className="search"><Search size={16}/><input placeholder="搜索故事…" aria-label="搜索故事" value={q} onChange={e=>setQuery(e.target.value)}/>
          {q&&<IconButton icon={X} size={14} label="清除搜索" onClick={()=>setQuery('')}/>}
        </div>
        {filterRow('all','全部故事',available.length,LibraryBig)}
        {filterRow('fav','我的收藏',available.filter(s=>s.favorite).length,Heart)}
        {deleted>0&&filterRow('trash','回收站',deleted,Trash2)}
        <div className="row shelf-row">
          <button className="row" onClick={()=>shelves.length?setShowShelves(!showShelves):w.show('shelves')}>
            <Folder size={17}/>我的书架{shelves.length>0&&<ChevronDown className={showShelves?'':'folded'} size={14}/>}
          </button>
          {shelves.length>0&&<IconButton icon={Settings2} label="管理书架" size={15} onClick={()=>w.show('shelves')}/>}
          <IconButton icon={FolderPlus} label="新建书架" size={16} onClick={()=>void addShelf().catch(w.fail)}/>
        </div>
        {showShelves&&shelves.length>0&&<div className="shelf-list">
          {shelves.map(s=>filterRow(s.id,shelfPath(s,shelves),available.filter(a=>a.shelf===s.id).length,BookMarked))}
        </div>}
      </div>
      <div className="story-list-heading">
        <span>{q?'搜索结果':filter==='fav'?'已收藏':filter==='trash'?'已删除':shelves.find(s=>s.id===filter)?.name||'故事列表'}</span>
        <div className="anchor">
          <IconButton icon={ArrowDownWideNarrow} label="排序和显示" onClick={()=>setSort(!sort)} size={16}/>
          {sort&&<SortMenu close={()=>setSort(false)}/>}
        </div>
      </div>
      <div className={'story-list'+(w.prefs.compact?' compact':'')}>
        {results.map(item=><StoryRow item={item} key={item.id}/>)}
        {!results.length&&<div className="empty"><FilePenLine size={24}/><span>{term?(!hits&&w.state.persistent?'正在搜索正文…':'没有匹配的故事'):filter==='fav'?'还没有收藏故事':filter==='trash'?'回收站是空的':'这个书架还没有故事'}</span></div>}
      </div>
    </div>
    <div className="library-actions">
      <Button icon={Plus} className="new-story" onClick={()=>w.show('new',{key:shelves.find(s=>s.id===filter)?.id})}>新建故事</Button>
      <Button icon={Import} variant="ghost" onClick={()=>chooseStories(w)}>导入文件</Button>
    </div>
    <div className="account-bar">
      <button className="service-button" onClick={()=>w.show('settings',{key:'connection'})}>
        <span className={'service-icon'+(w.endpoint.key?' online':'')}>{w.endpoint.key?<Sparkles size={16}/>:<KeyRound size={16}/>}</span>
        <span><b>{providerLabels[w.endpoint.provider]}</b><small>{w.endpoint.key?'已配置密钥':w.endpoint.provider==='sakura'&&!w.endpoint.url?'正在加载地址…':'设置 API 密钥'}</small></span>
      </button>
      <IconButton icon={Settings2} label="用户设置" size={20} onClick={()=>w.show('settings',{key:'interface'})}/>
    </div>
  </>
}
