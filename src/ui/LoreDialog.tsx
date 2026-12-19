import { useMemo, useState } from 'react'
import { ArrowLeft, BookMarked, Check, CheckSquare, ChevronDown, ChevronRight, Copy, Download, Eye, EyeOff, FolderPlus, Image, Import, Pencil, Plus, Search, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { activateLore } from '../core/lore'
import { storyStep } from '../core/manuscript'
import { buildAttg, categoryEntry, loreEntry, newCategory } from '../core/story'
import type { Category, Lorebook, LoreEntry } from '../core/types'
import { download, downloadJson, uid } from '../core/utils'
import { exportLorebook, mergeBooks, parseLorebook } from '../files/formats'
import { Button, chooseFiles, IconButton, Modal, Select, useStudio } from './common'
import { CategoryFields, EntryFields } from './LoreFields'

export function LoreDialog({initial,text=''}:{initial?:string;text?:string}){
  const w=useStudio(),s=w.settings,book=s.lorebook
  const [draft,setDraft]=useState(()=>loreEntry())
  const [selected,select]=useState(initial==='new'?draft.id:initial||book.entries[0]?.id||'')
  const [detail,showDetail]=useState(!!initial)
  const [query,setQuery]=useState('')
  const [sort,setSort]=useState('default')
  const [filter,setFilter]=useState('all')
  const [collapsed,collapse]=useState<string[]>([])
  const [bulk,setBulk]=useState(false)
  const [chosen,setChosen]=useState<string[]>([])
  const [target,setTarget]=useState('')
  const [started,setStarted]=useState(false)
  const doc=w.doc
  const activation=useMemo(()=>{
    const list=activateLore(s,w.text,storyStep(doc),[buildAttg(s),s.memory,s.note].join('\n'))
    return new Map(list.map(a=>[a.entry.id,a]))
  },[s,w,doc])
  const entry=book.entries.find(item=>item.id===selected)??(selected===draft.id?draft:undefined)
  const category=book.categories.find(item=>item.id===selected)
  const active=activation.get(selected)
  const matches=book.entries.filter(e=>{
    if(filter==='active'&&!activation.get(e.id)?.active||filter==='disabled'&&e.enabled||filter==='hidden'&&!e.hidden)return false
    const term=query.trim().toLowerCase()
    if(!term)return true
    return [e.displayName,...e.keys,e.hidden?'':e.text,e.notes,book.categories.find(c=>c.id===e.category)?.name].join('\n').toLowerCase().includes(term)
  })
  if(sort==='title')matches.sort((a,b)=>a.displayName.localeCompare(b.displayName,'zh-CN'))
  if(sort==='updated')matches.sort((a,b)=>b.lastUpdatedAt-a.lastUpdatedAt)
  if(sort==='priority')matches.sort((a,b)=>b.contextConfig.budgetPriority-a.contextConfig.budgetPriority)
  const keySet=new Set(chosen)
  const editing=w.state.running?.action.kind==='lore'
  const update=(part:Partial<Lorebook>)=>w.configure({lorebook:{...w.settings.lorebook,...part}})
  function choose(id:string){
    if(editing)return
    select(id)
    showDetail(!!id)
    setBulk(false)
  }
  function add(categoryId=''){
    const item=categoryEntry(book.categories.find(c=>c.id===categoryId))
    setStarted(true)
    setDraft(item)
    setFilter('all');setQuery('')
    collapse(collapsed.filter(id=>id!==categoryId))
    choose(item.id)
  }
  // Keep an empty new entry as a draft until the first edit.
  function patchEntry(part:Partial<LoreEntry>){
    if(!entry)return
    const list=w.settings.lorebook.entries
    const prev=list.find(item=>item.id===entry.id)
    const next={...(prev??entry),...part,lastUpdatedAt:Date.now()}
    update({entries:prev?list.map(item=>item.id===entry.id?next:item):[...list,next]})
  }
  function patchCategory(part:Partial<Category>){
    update({categories:book.categories.map(c=>c.id===selected?{...c,...part}:c)})
  }
  async function addCategory(){
    const name=await w.ask('新增分类','给一组相关设定取个名字。',{label:'分类名称',confirm:'创建'})
    if(!name)return
    const item=newCategory(name)
    update({categories:[...book.categories,item]})
    choose(item.id)
  }
  function copy(){
    if(!entry)return
    const next={...structuredClone(entry),id:uid(),displayName:(entry.displayName||'未命名条目')+' · 副本',lastUpdatedAt:Date.now()}
    update({entries:[...book.entries,next]})
    choose(next.id)
  }
  async function remove(ids:string[]){
    if(!ids.length||!await w.ask('移除设定条目？','将从当前故事的设定集中删除 '+ids.length+' 个条目。此操作无法撤销。',{confirm:'移除',danger:true}))return
    const removed=new Set(ids)
    const entries=book.entries.filter(e=>!removed.has(e.id))
    update({entries})
    setChosen([])
    setBulk(false)
    if(removed.has(selected)){select(entries[0]?.id??'');showDetail(false)}
  }
  async function removeCategory(){
    if(!category||!await w.ask('删除分类？','该分类下的所有条目会保留，移回「未分类」。',{confirm:'删除分类',danger:true}))return
    update({categories:book.categories.filter(c=>c!==category),entries:book.entries.map(e=>e.category===category.id?{...e,category:''}:e)})
    choose('')
  }
  function changeMany(part:Partial<LoreEntry>){
    update({entries:book.entries.map(e=>keySet.has(e.id)?{...e,...part,lastUpdatedAt:Date.now()}:e)})
    w.notify('已更新 '+chosen.length+' 个条目')
    setChosen([]);setBulk(false)
  }
  async function load(){
    const files=await chooseFiles('.json,.lorebook,.png,.story,.scenario',true)
    if(!files.length)return
    const {readFile,extractBook}=await import('../files/archive')
    let lib=book
    for(const file of files){
      const buf=await readFile(file)
      const data=/\.png$/i.test(file.name)?extractBook(buf):JSON.parse(new TextDecoder().decode(buf))
      lib=mergeBooks(lib,parseLorebook(data?.content?.lorebook??data))
    }
    update(lib)
    choose(lib.entries[book.entries.length]?.id??'')
    setFilter('all');setQuery('')
    w.notify('已导入 '+(lib.entries.length-book.entries.length)+' 个条目')
  }
  async function save(png=false){
    const part=bulk?{entries:book.entries.filter(e=>keySet.has(e.id)),categories:book.categories.filter(c=>book.entries.some(e=>e.category===c.id&&keySet.has(e.id)))}:book
    if(part.entries.some(e=>e.hidden)&&!await w.ask('文件含有隐藏条目','隐藏内容将以可读取的形式包含在导出文件里。',{confirm:'继续导出'}))return
    const data=exportLorebook(part,s.model)
    const name=(w.story.title||'故事')+' · 设定集'
    if(png){
      const [file]=await chooseFiles('image/png')
      if(!file)return
      const {readFile,embedBook}=await import('../files/archive')
      download(new Blob([embedBook(await readFile(file),data)],{type:'image/png'}),name+'.png')
    }else downloadJson(data,name+'.lorebook')
  }
  function list(c?:Category){
    const id=c?.id??''
    const items=matches.filter(e=>(e.category===id||(!c&&!book.categories.some(cat=>cat.id===e.category))))
    if((query||filter!=='all'||!c)&&!items.length)return null
    return <section className="lore-group" key={id}>
      <div className="row">
        <button className="row grow" aria-expanded={!collapsed.includes(id)} onClick={()=>collapse(collapsed.includes(id)?collapsed.filter(i=>i!==id):[...collapsed,id])}>
          {collapsed.includes(id)?<ChevronRight size={15}/>:<ChevronDown size={15}/>}
          <b className={'ellipsis '+(c&&!c.enabled?'off':'')}>{c?c.name||'未命名分类':'未分类'}</b><small>{items.length}</small>
        </button>
        {c&&<IconButton label={'编辑分类 '+c.name} active={selected===c.id} size={14} icon={Pencil} disabled={editing} onClick={()=>choose(c.id)}/>}
        <IconButton label={'添加到'+(c?.name||'未分类')} icon={Plus} size={16} disabled={editing} onClick={()=>add(id)}/>
      </div>
      {!collapsed.includes(id)&&items.map(e=>{
        const a=activation.get(e.id)!
        return <button className={'lore-row '+((bulk?keySet.has(e.id):selected===e.id)?'selected':'')+(e.enabled&&c?.enabled!==false?'':' off')}
          key={e.id} title={a.reason+(a.key?' · '+a.key:'')} disabled={editing} onClick={()=>bulk?setChosen(keySet.has(e.id)?chosen.filter(i=>i!==e.id):[...chosen,e.id]):choose(e.id)}>
          {bulk?<span className={'tick '+(keySet.has(e.id)?'checked':'')}>{keySet.has(e.id)&&<Check size={12}/>}</span>:<i className={'dot '+(a.active?'on':'')}/>}
          <span className="grow ellipsis">{e.displayName||'未命名条目'}</span>
          {e.hidden&&<EyeOff size={13}/>}
          {a.active&&<small>已触发</small>}
        </button>
      })}
    </section>
  }
  const all=matches.length>0&&matches.every(e=>keySet.has(e.id))
  const chosenCount=bulk?chosen.length:book.entries.length
  return <Modal title="设定集" width="full" className="lore-modal" subtitle={book.entries.length+' 个条目 · '+[...activation.values()].filter(a=>a.active).length+' 个预计触发'}
    onClose={()=>{if(editing)w.stop();w.close()}}
    footer={<>
      <Button icon={Import} disabled={editing||bulk} onClick={()=>void load().catch(w.fail)}>导入</Button>
      <Button icon={Download} disabled={!chosenCount&&!(!bulk&&book.categories.length)} onClick={()=>void save().catch(w.fail)}>导出{bulk?'所选':''}</Button>
      <IconButton icon={Image} label="将设定集嵌入 PNG 文件" disabled={!chosenCount} onClick={()=>void save(true).catch(w.fail)}/>
      <span className="grow"/>
      <Button icon={Eye} className="lore-preview" onClick={()=>w.show('context')}>查看上下文</Button>
      <Button variant="primary" icon={Check} disabled={editing} onClick={()=>w.close()}>完成</Button>
    </>}>
    <div className={'split-layout lore-split '+(detail&&!bulk?'has-detail':'')}>
      <div className="lore-tree">
        <div className="row">
          <Button icon={Plus} variant="primary" className="grow" disabled={editing} onClick={()=>add(category?.id??'')}>新增条目</Button>
          <IconButton icon={FolderPlus} label="新增分类" disabled={editing} onClick={()=>void addCategory()}/>
          <IconButton icon={CheckSquare} label="批量操作" active={bulk} disabled={editing} onClick={()=>{setBulk(!bulk);setChosen([])}}/>
        </div>
        <div className="search"><Search size={16}/><input aria-label="搜索设定集" placeholder="搜索条目或触发词…" value={query} onChange={e=>setQuery(e.target.value)}/>
          {query&&<IconButton icon={X} label="清空搜索" onClick={()=>setQuery('')}/>}</div>
        <div className="row">
          <Select label="筛选条目" options={[['all','全部'],['active','已触发'],['disabled','已停用'],['hidden','已隐藏']]} value={filter} onChange={setFilter}/>
          <Select label="条目排序" options={[['default','原始顺序'],['updated','最近编辑'],['title','名称'],['priority','优先级']]} value={sort} onChange={setSort}/>
        </div>
        {bulk&&<div className="stack-sm bulk-tools">
          <div className="row apart"><button className="text-action" onClick={()=>setChosen(all?[]:matches.map(e=>e.id))}>{all?'取消全选':'全选结果'}</button>
            <small>已选 {chosen.length}</small>
            <IconButton icon={Check} label="批量启用" disabled={!chosen.length} onClick={()=>changeMany({enabled:true})}/>
            <IconButton icon={EyeOff} label="批量停用" disabled={!chosen.length} onClick={()=>changeMany({enabled:false})}/>
            <IconButton icon={Trash2} label="批量移除" disabled={!chosen.length} onClick={()=>void remove(chosen)}/>
          </div>
          <div className="row"><Select label="移动目标分类" options={[['','未分类'],...book.categories.map(c=>[c.id,c.name] as [string,string])]} value={target} onChange={setTarget}/>
            <Button disabled={!chosen.length} onClick={()=>changeMany({category:target})}>移动</Button></div>
        </div>}
        <div className="grow scroll">
          {book.categories.map(list)}{list()}
          {!matches.length&&<div className="empty">{book.entries.length?'没有匹配的条目':'还没有条目'}</div>}
        </div>
      </div>
      <div className="scroll split-content" key={selected}>
        <div className="stack">
          <div className="row">
            <IconButton icon={ArrowLeft} label="返回设定列表" className="lore-back" disabled={editing} onClick={()=>showDetail(false)}/>
            <span className="grow row">
              {category?<><SlidersHorizontal size={16}/>分类设置</>:<><BookMarked size={16}/>条目设置</>}
              {active&&<small className={active.active?'success-text':''}>{active.reason}</small>}
            </span>
            {entry&&<IconButton label="复制条目" icon={Copy} disabled={editing} onClick={copy}/>}
            {category&&<IconButton label="在此分类新建" icon={Plus} onClick={()=>add(category.id)}/>}
            {(category||active)&&<IconButton label={category?'删除分类':'移除条目'} icon={Trash2} disabled={editing} onClick={()=>void (category?removeCategory():remove([selected]))}/>}
          </div>
          {category?<CategoryFields item={category} patch={patchCategory}/>:entry?<>
            {text&&!started&&selected===draft.id&&!active&&<div className="info-box">
              <div className="stack-sm grow"><p className="sample">{text}</p>
                <div className="row wrap">
                  <Button onClick={()=>{patchEntry({text});setStarted(true)}}>作为条目内容</Button>
                  <Button onClick={()=>{patchEntry({displayName:text.trim(),keys:[text.trim()]});setStarted(true)}}>作为名称与触发词</Button>
                </div>
              </div>
            </div>}
            <EntryFields entry={entry} patch={patchEntry} fresh={entry.id===draft.id}/>
          </>:<div className="empty"><BookMarked size={42}/><h3>为故事补充设定</h3><p>记录人物、地点与世界观。故事中出现相应触发词时，模型就能获得这些信息。</p><Button icon={Plus} onClick={()=>add()}>新建第一个条目</Button></div>}
        </div>
      </div>
    </div>
  </Modal>
}
