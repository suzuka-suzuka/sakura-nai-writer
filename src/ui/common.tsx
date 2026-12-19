import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { Check, ChevronDown, ChevronRight, LoaderCircle, X, type LucideIcon } from 'lucide-react'
import type { Studio } from '../studio'
import { clamp, errorText } from '../core/utils'
import { tokenize } from '../core/engine'
import { vocabulary } from '../core/models'

export const StudioContext=createContext<Studio|null>(null)
export function useStudio(){
  const studio=useContext(StudioContext)!
  useSyncExternalStore(studio.subscribe,studio.snapshot)
  return studio
}
export function IconButton({icon:Icon,label,size=18,className='',active,...props}:{
  icon:LucideIcon;label:string;size?:number;active?:boolean
}&ButtonHTMLAttributes<HTMLButtonElement>){
  return <button type="button" title={label} aria-label={label} aria-pressed={active} className={'icon '+className+(active?' selected':'')} {...props}>
    <Icon size={size} aria-hidden="true"/>
  </button>
}
export function Button({icon:Icon,children,busy=false,variant='normal',className='',...props}:{
  icon?:LucideIcon;children?:ReactNode;busy?:boolean;variant?:'normal'|'primary'|'danger'|'ghost'
}&ButtonHTMLAttributes<HTMLButtonElement>){
  return <button type="button" className={'btn '+variant+' '+className} {...props} disabled={busy||props.disabled}>
    {busy?<LoaderCircle className="spin" size={17}/>:Icon?<Icon size={17} aria-hidden="true"/>:null}{children}
  </button>
}
export function Field({label,help,children,aside,className=''}:{label:string;help?:ReactNode;aside?:ReactNode;children:ReactNode;className?:string}){
  return <div className={'field '+className}>
    <div className="field-heading"><span>{label}</span>{aside}</div>
    {children}
    {help&&<div className="hint">{help}</div>}
  </div>
}
export function Toggle({value,onChange,label,help,disabled=false}:{value:boolean;onChange:(on:boolean)=>void;label:string;help?:ReactNode;disabled?:boolean}){
  return <button type="button" role="switch" aria-checked={value} disabled={disabled} className="toggle" onClick={()=>onChange(!value)}>
    <span>{label}{help&&<small>{help}</small>}</span>
    <i><span/></i>
  </button>
}
export function Select({label,value,options,onChange,disabled,className=''}:{
  label:string;value:string;options:([string,string]|[string,string,boolean])[];onChange:(value:string)=>void;disabled?:boolean;className?:string
}){
  return <div className={'select '+className}>
    <select aria-label={label} value={value} onChange={e=>onChange(e.target.value)} disabled={disabled}>
      {options.map(([key,name,off])=><option key={key} value={key} disabled={off}>{name}</option>)}
    </select><ChevronDown size={16}/>
  </div>
}
export function NumberBox({value,onChange,min=0,max=100,step=1,label,...props}:{
  label:string;value:number;onChange:(n:number)=>void;min?:number;max?:number;step?:number
}&Omit<InputHTMLAttributes<HTMLInputElement>,'value'|'onChange'|'max'|'min'|'step'>){
  const [local,setLocal]=useState<string|null>(null)
  const convert=(n:number)=>clamp(step===1?Math.trunc(n):+n.toFixed(6),min,max)
  return <input type="number" inputMode={step===1?'numeric':'decimal'} value={local??value}
    aria-label={label} min={min} max={max} step={step} onChange={e=>{
      const raw=e.target.value,n=Number(raw)
      setLocal(raw)
      if(raw!==''&&n>=min&&n<=max)onChange(convert(n))
    }} onBlur={()=>{
      if(local!=null&&local!==''&&Number.isFinite(Number(local)))onChange(convert(Number(local)))
      setLocal(null)
    }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} {...props}/>
}
export function Slider({label,value,onChange,min=0,max=100,step=1,help}:{
  label:string;value:number;onChange:(v:number)=>void;min?:number;max?:number;step?:number;help?:string
}){
  return <div className="slider">
    <div className="row apart"><span title={help}>{label}</span>
      <NumberBox label={label+'数值'} value={value} min={min} max={max} step={step} onChange={onChange}/>
    </div>
    <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
      style={{background:'linear-gradient(to right, var(--accent) '+((value-min)/(max-min)*100)+'%, var(--track) 0%)'}}
      onChange={e=>onChange(+e.target.value)}/>
  </div>
}
export function Fold({label,icon:Icon,children,defaultOpen=false,count}:{label:string;icon?:LucideIcon;children:ReactNode;defaultOpen?:boolean;count?:number}){
  const [open,setOpen]=useState(defaultOpen)
  return <section className={'fold'+(open?' is-open':'')}>
    <button className="fold-header" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {Icon&&<Icon size={17}/>}<span>{label}</span>{count!=null&&<small>{count}</small>}
      {open?<ChevronDown size={16}/>:<ChevronRight size={16}/>}
    </button>
    {open&&<div className="fold-content">{children}</div>}
  </section>
}
export function Modal({title,subtitle,children,footer,width='medium',onClose,className=''}:{
  title:string;subtitle?:ReactNode;children:ReactNode;footer?:ReactNode;width?:'small'|'medium'|'wide'|'full';onClose?:()=>void;className?:string
}){
  const w=useStudio()
  const dialog=useRef<HTMLDialogElement>(null)
  const dismiss=onClose??(()=>w.close())
  useLayoutEffect(()=>{
    const element=dialog.current!
    element.showModal()
    const focus=element.querySelector<HTMLElement>('[data-initial]')
    if(focus){focus.focus();if(focus instanceof HTMLInputElement)focus.select()}
    else element.focus()
    return ()=>element.close()
  },[])
  const outside=useRef(false)
  return <dialog ref={dialog} aria-label={title} className={'modal '+width+' '+className}
    onCancel={e=>{e.preventDefault();dismiss()}}
    onPointerDown={e=>{outside.current=e.target===e.currentTarget}}
    onClick={e=>{if(outside.current && e.target===e.currentTarget)dismiss()}}>
    <div className="modal-frame">
      <header className="modal-header">
        <div><h2>{title}</h2>{subtitle&&<div className="hint">{subtitle}</div>}</div>
        <IconButton icon={X} label="关闭" onClick={dismiss} size={20}/>
      </header>
      <div className="modal-body">{children}</div>
      {footer&&<footer className="modal-footer">{footer}</footer>}
    </div>
    {w.state.notice&&w.state.layers.length>0&&<Toast/>}
  </dialog>
}
export function Toast(){
  const w=useStudio()
  const notice=w.state.notice
  return notice?<div role={notice.error?'alert':'status'} className={'toast'+(notice.error?' error':'')}>
    {!notice.error&&<Check size={16}/>}<span>{notice.text}</span>
    <IconButton icon={X} size={14} label="关闭通知" onClick={()=>w.update({notice:undefined})}/>
  </div>:null
}
export function Tabs({active,onChange,items,className=''}:{
  active:string;onChange:(id:string)=>void;items:[string,string,LucideIcon?][];className?:string
}){
  const ref=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const el=ref.current!
    const reveal=()=>{
      const button=el.querySelector<HTMLElement>('.active')
      if(!button||el.clientWidth>=el.scrollWidth)return
      const group=el.getBoundingClientRect(),tab=button.getBoundingClientRect()
      if(tab.right>group.right||tab.left<group.left)el.scrollLeft+=tab.left-group.left-(group.width-tab.width)/2
    }
    reveal()
    const observer=new ResizeObserver(reveal)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[active])
  return <div className={'tabs '+className} ref={ref}>
    {items.map(([id,label,Icon])=><button type="button" key={id} className={active===id?'active':''}
      onClick={()=>onChange(id)} aria-pressed={active===id}>{Icon&&<Icon size={16}/>}<span>{label}</span></button>)}
  </div>
}
export function useCounts([first,second]:[string,string?],model:string) {
  const [counts,setCounts]=useState<number[]>([])
  const [err,setError]=useState('')
  useEffect(()=>{
    let cancelled=false
    const timer=setTimeout(()=>{
      tokenize(vocabulary(model),second===undefined?[first]:[first,second]).then(result=>{
        if(!cancelled){setCounts(result.counts);setError('')}
      }).catch(e=>{if(!cancelled)setError(errorText(e))})
    },240)
    return ()=>{cancelled=true;clearTimeout(timer)}
  },[model,first,second])
  return {counts,err}
}
export function useDismiss(onDismiss:()=>void){
  const ref=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const onPointer=(e:Event)=>{if(!ref.current?.contains(e.target as Node))onDismiss()}
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();onDismiss()}}
    document.addEventListener('pointerdown',onPointer)
    document.addEventListener('keydown',onKey)
    return ()=>{document.removeEventListener('pointerdown',onPointer);document.removeEventListener('keydown',onKey)}
  },[onDismiss])
  return ref
}
export function chooseFiles(accept:string,multiple=false):Promise<File[]>{
  const input=document.createElement('input')
  input.type='file'
  input.accept=accept
  input.multiple=multiple
  return new Promise(resolve=>{
    input.onchange=()=>resolve(Array.from(input.files??[]))
    input.oncancel=()=>resolve([])
    input.click()
  })
}
export const storyTypes='.txt,.md,.story,.scenario,.json,.zip'
export const chooseStories=(w:Studio)=>void chooseFiles(storyTypes,true).then(files=>w.importStories(files)).catch(w.fail)
