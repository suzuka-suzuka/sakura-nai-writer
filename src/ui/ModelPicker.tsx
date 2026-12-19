import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, Check, ChevronDown, Plus } from 'lucide-react'
import { modelDirectory } from '../core/modelDirectory'
import { modelName, validModel } from '../core/models'
import { useStudio } from './common'
import { ModelArt } from './ModelArt'

const CUSTOM='__other'
const displayName=(id:string)=>modelName(id).replace(/ · 旧版$/,'')
type PickerProps={
  value:string
  onChange:(id:string)=>void
  label?:string
  extra?:[string,string][]
}

// The panel and dialog bodies clip overflow. Keep the menu in the same themed
// root (and the same modal, when present) and position it against the viewport.
function attachMenu(button:HTMLButtonElement,menu:HTMLDivElement,close:()=>void){
  function place(){
    const anchor=button.getBoundingClientRect()
    if(!anchor.width||!anchor.height||button.closest('[inert]')){close();return}
    const viewport=window.visualViewport
    const top=viewport?.offsetTop??0,left=viewport?.offsetLeft??0
    const right=left+(viewport?.width??window.innerWidth)
    const bottom=top+(viewport?.height??window.innerHeight)
    const gap=6,edge=10
    const width=Math.min(Math.max(anchor.width,230),right-left-edge*2)
    const above=anchor.top-top-gap-edge,below=bottom-anchor.bottom-gap-edge
    menu.style.width=width+'px'
    menu.style.left=Math.max(left+edge,Math.min(anchor.left,right-edge-width))+'px'
    const maxHeight=472
    const height=Math.min(maxHeight,menu.scrollHeight+2)
    const up=below<height&&above>below
    const available=up?above:below
    menu.style.maxHeight=Math.max(0,Math.min(maxHeight,available))+'px'
    menu.style.top=(up?anchor.top-gap-menu.offsetHeight:anchor.bottom+gap)+'px'
    menu.dataset.side=up?'up':'down'
  }
  function outside(event:Event){
    const target=event.target as Node
    if(!menu.contains(target)&&!button.contains(target))close()
  }
  function scroll(event:Event){
    if(event.target instanceof Node&&event.target.contains(button))place()
  }
  place()
  const observer=new ResizeObserver(place)
  observer.observe(button)
  const visibility=new IntersectionObserver(([entry])=>{if(!entry.isIntersecting)close()})
  visibility.observe(button)
  document.addEventListener('pointerdown',outside,true)
  document.addEventListener('focusin',outside,true)
  document.addEventListener('scroll',scroll,true)
  window.addEventListener('resize',place)
  window.visualViewport?.addEventListener('resize',place)
  window.visualViewport?.addEventListener('scroll',place)
  return ()=>{
    observer.disconnect()
    visibility.disconnect()
    document.removeEventListener('pointerdown',outside,true)
    document.removeEventListener('focusin',outside,true)
    document.removeEventListener('scroll',scroll,true)
    window.removeEventListener('resize',place)
    window.visualViewport?.removeEventListener('resize',place)
    window.visualViewport?.removeEventListener('scroll',place)
  }
}

export function ModelPicker({value,onChange,label='AI 模型',extra=[]}:PickerProps){
  const w=useStudio()
  const button=useRef<HTMLButtonElement>(null)
  const menu=useRef<HTMLDivElement>(null)
  const listId=useId()
  const [host,setHost]=useState<HTMLElement|null>(null)
  const [active,setActive]=useState(value)
  const [keyboard,setKeyboard]=useState(false)
  const search=useRef({text:'',at:0})
  const {groups}=modelDirectory(w.endpoint,value)
  const ids=[...extra.map(([id])=>id),...groups.flatMap(g=>g.ids),CUSTOM]
  const names=new Map([...extra,[CUSTOM,'自定义模型 ID…'] as [string,string]])
  const name=(id:string)=>names.get(id)??displayName(id)
  const optionId=(id:string)=>listId+'-'+id
  const open=!!host
  function show(id=value){
    const el=button.current!
    el.focus({preventScroll:true})
    setActive(id)
    setHost(el.closest<HTMLElement>('dialog,.app'))
  }
  function close(){
    setHost(null)
    setKeyboard(false)
    search.current={text:'',at:0}
  }
  useLayoutEffect(()=>{
    if(host)return attachMenu(button.current!,menu.current!,close)
  },[host])
  useLayoutEffect(()=>{
    if(!host)return
    const list=menu.current!,row=document.getElementById(listId+'-'+active)
    if(!row)return
    const y=row.offsetTop,limit=y+row.offsetHeight-list.clientHeight
    if(y<list.scrollTop)list.scrollTop=y-4
    else if(limit>list.scrollTop)list.scrollTop=limit+4
  },[host,active,listId])
  function choose(id:string){
    close()
    button.current?.focus({preventScroll:true})
    if(id===CUSTOM){
      void w.ask('自定义模型','填写此服务实际支持的模型 ID。',{label:'模型 ID',confirm:'使用'}).then(model=>{
        if(model&&validModel(model))onChange(model)
        else if(model)w.notify('无效的模型 ID',true)
      })
    }else if(id!==value)onChange(id)
  }
  function keyDown(event:KeyboardEvent<HTMLButtonElement>){
    if(event.nativeEvent.isComposing||event.ctrlKey||event.metaKey)return
    const key=event.key
    if(key==='Tab'){close();return}
    if(key==='Escape'&&!open)return
    const i=ids.indexOf(active)
    if(key==='Escape')close()
    else if(key==='Enter'||key===' '){
      if(!event.repeat){
        if(open)choose(active)
        else {setKeyboard(true);show()}
      }
    }else if(key==='ArrowDown'||key==='ArrowUp'){
      setKeyboard(true)
      if(!open)show()
      else setActive(ids[Math.min(ids.length-1,Math.max(0,i+(key==='ArrowDown'?1:-1)))])
    }else if(key==='Home'||key==='End'){
      setKeyboard(true)
      show(key==='Home'?ids[0]:CUSTOM)
    }else if(key.length===1&&!event.altKey){
      const now=performance.now()
      const text=(now-search.current.at>700?'':search.current.text)+key.toLowerCase()
      const find=(prefix:string)=>ids.find(id=>name(id).toLowerCase().startsWith(prefix))
      const result=find(text)
      search.current={text:result===undefined?key.toLowerCase():text,at:now}
      const match=result??find(search.current.text)
      if(match!==undefined){setKeyboard(true);show(match)}
    }else return
    event.preventDefault()
    event.stopPropagation()
  }
  function option(id:string){
    const selected=id===value
    return <div key={id} id={optionId(id)} role="option" aria-selected={selected}
      className={'model-option'+(id===CUSTOM?' model-custom':'')} data-active={id===active} data-model={id}
      title={id&&id!==CUSTOM?id:undefined} onClick={()=>choose(id)}>
      {id===CUSTOM?<Plus size={17} aria-hidden/>:id?<ModelArt model={id}/>:<BookOpen size={17} aria-hidden/>}
      <span>{name(id)}</span>
      {selected&&<Check className="model-check" size={17} aria-hidden/>}
    </div>
  }
  return <>
    <button ref={button} type="button" className="model-picker" role="combobox" aria-label={label}
      aria-expanded={open} aria-haspopup="listbox" aria-controls={open?listId:undefined}
      aria-activedescendant={open?optionId(active):undefined} title={open?undefined:value||name(value)}
      onClick={()=>open?close():show()} onKeyDown={keyDown}>
      {value?<ModelArt model={value}/>:<BookOpen size={17} aria-hidden/>}
      <span>{name(value)}</span><ChevronDown size={16} aria-hidden/>
    </button>
    {host&&createPortal(<div className="model-menu" role="listbox" aria-label={label} id={listId} ref={menu}
      data-keyboard={keyboard} onPointerMove={keyboard?()=>setKeyboard(false):undefined} onMouseDown={e=>e.preventDefault()}>
      {extra.map(([id])=>option(id))}
      {groups.map(group=><div role="group" aria-label={group.label} key={group.label}>
        <div className="model-caption" aria-hidden>{group.label}</div>
        {group.ids.map(option)}
      </div>)}
      {option(CUSTOM)}
    </div>,host)}
  </>
}
