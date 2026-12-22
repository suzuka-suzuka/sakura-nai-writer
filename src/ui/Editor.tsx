import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Annotation, Compartment, EditorSelection, EditorState, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, keymap, placeholder } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { openSearchPanel, search, searchKeymap } from '@codemirror/search'
import { BookOpenText, Camera, CaseSensitive, ClipboardCopy, CornerDownLeft, Mic2, Replace, Sparkles, WandSparkles, X } from 'lucide-react'
import { commit, editChange, format, length, plain, probabilityRanges, storyStep, styles } from '../core/manuscript'
import type { Run, SelectionRange } from '../core/types'
import { clamp } from '../core/utils'
import type { Studio } from '../studio'
import { IconButton, useDismiss, useStudio } from './common'
import { positionStyle } from './Library'

const internal=Annotation.define<boolean>()
const updateMarks=StateEffect.define<ReturnType<typeof Decoration.set>>()
const spans=StateField.define({
  create:()=>Decoration.none,
  update(previous,tr){
    for(const e of tr.effects)if(e.is(updateMarks))return e.value
    return previous.map(tr.changes)
  },
  provide:field=>EditorView.decorations.from(field),
})
const translations={
  'Find':'查找','Replace':'替换','next':'下一个','previous':'上一个','all':'全部','replace':'替换','replace all':'全部替换',
  'match case':'区分大小写','regexp':'正则表达式','by word':'全字匹配','close':'关闭','Go to line':'转到行','Go':'前往',
  'replaced $ matches':'已替换 $ 处','replaced match':'已替换','No matches':'没有匹配内容','Selection deleted':'已删除选区',
}
function markRuns(runs:Run[],w:Studio){
  const ranges=[]
  let pos=0
  for(const run of runs){
    if(!run.text)continue
    const classes=['from-'+run.origin]
    for(const [name,mask] of Object.entries(styles))if(run.style&mask)classes.push('text-'+name)
    ranges.push(Decoration.mark({class:classes.join(' ')}).range(pos,pos+run.text.length))
    pos+=run.text.length
  }
  const prefs=w.prefs
  if(prefs.speech!=='none'||w.settings.mode==='adventure'){
    const text=plain(runs)
    if(prefs.speech!=='none'){
      const quotes=/“[^”\n]*”|「[^」\n]*」|『[^』\n]*』|"[^"\n]*"/gu
      let from=0
      const decorate=(start:number,end:number)=>{if(start<end)ranges.push(Decoration.mark({class:'speech-mark'}).range(start,end))}
      for (const m of text.matchAll(quotes)){
        if(prefs.speech==='dialogue')decorate(m.index,m.index+m[0].length)
        else decorate(from,m.index)
        from=m.index+m[0].length
      }
      if(prefs.speech==='narration')decorate(from,text.length)
    }
    if(w.settings.mode==='adventure')for(const m of text.matchAll(/^> .+$/gm))ranges.push(Decoration.mark({class:'command-mark'}).range(m.index,m.index+m[0].length))
  }
  const last=w.state.last
  if(prefs.inlineProbabilities&&last?.node===w.doc.current&&!w.busy&&last.probabilities.length){
    for(const [i,range] of probabilityRanges(w.doc,last)){
      const p=last.probabilities[i]
      const data={'data-token':String(i),title:(p.probability*100).toFixed(1)+'% · 点击查看候选词'}
      ranges.push(Decoration.mark({class:'inline-token '+(p.probability>.65?'high':p.probability>.2?'medium':'low'),attributes:data}).range(range.from,range.to))
    }
  }
  return Decoration.set(ranges,true)
}
const lock=new Compartment()
const spellcheck=new Compartment()
const editing=(locked:boolean)=>[EditorState.readOnly.of(locked),EditorView.editable.of(!locked)]
const spelling=(on:boolean)=>EditorView.contentAttributes.of({
  spellcheck:String(on),'aria-label':'故事正文','aria-multiline':'true','autocapitalize':'sentences','role':'textbox',
})
function menuRange(w:Studio){
  const selected=w.editor?.selected()??w.state.selection
  if(selected.from!==selected.to)return selected
  const text=w.text
  const from=selected.from>0?text.lastIndexOf('\n',selected.from-1)+1:0
  const end=text.indexOf('\n',selected.from)
  return {from,to:end===-1?text.length:end}
}
export function openTool(w:Studio) {
  const range=menuRange(w)
  if(range.to===range.from){w.show('inspiration',{key:'instruction'});return}
  w.show('tool',{range})
}
export function EditorMenu({pos,close}:{pos:{x:number;y:number};close:()=>void}){
  const w=useStudio(),ref=useDismiss(close)
  const range=menuRange(w), text=w.text.slice(range.from,range.to)
  function act(callback:()=>void){close();callback()}
  return <div className="popover editor-menu" ref={ref} style={positionStyle(pos,236,410)}>
    <button disabled={!text} onClick={()=>act(()=>openTool(w))}><WandSparkles/>写作工具箱</button>
    <button onClick={()=>act(()=>void w.continue(true))}><CornerDownLeft/>从光标处续写</button>
    <button onClick={()=>act(()=>w.show('inspiration',{key:'instruction'}))}><Sparkles/>插入写作指令</button>
    <hr/>
    <button disabled={!text} onClick={()=>act(()=>w.show('lore',{key:'new',text}))}><BookOpenText/>加入设定集</button>
    <button disabled={!text} onClick={()=>act(()=>w.speak?.(text))}><Mic2/>朗读所选文字</button>
    <button disabled={!text} onClick={()=>act(()=>w.show('settings',{key:'voice',text}))}><Mic2/>选择声音或下载语音</button>
    <button disabled={!text} onClick={()=>act(()=>w.show('screenshot',{text}))}><Camera/>导出选段图片</button>
    <button disabled={!text} onClick={()=>act(()=>void navigator.clipboard.writeText(text).then(()=>w.notify('已复制选段')).catch(w.fail))}><ClipboardCopy/>复制选段</button>
    <button onClick={()=>act(()=>w.editor?.find())}><Replace/>查找与替换</button>
    <hr/>
    <div className="symbols"><CaseSensitive size={16}/>{['——','…','⁂','***','「」','{  }'].map(t=>
      <button key={t} title={'插入 '+t} onClick={()=>act(()=>w.editor?.insert(t))}>{t}</button>)}</div>
  </div>
}
function difference(previous:string,next:string) {
  let i=0
  while(i<previous.length&&previous[i]===next[i])i++
  let j=previous.length,k=next.length
  while(j>i&&k>i&&previous[j-1]===next[k-1]){j--;k--}
  return {from:i,to:j,insert:next.slice(i,k)}
}
export function Editor(){
  const w=useStudio()
  const parent=useRef<HTMLDivElement>(null)
  const view=useRef<EditorView|undefined>(undefined)
  const locked=useRef(w.busy)
  const spell=useRef(w.prefs.spellcheck)
  const [menu,setMenu]=useState<{x:number;y:number}>()
  const [hover,setHover]=useState<{from:number;to:number;top:number;doc:typeof w.doc}>()
  const [typingStyle,setTypingStyle]=useState<number|undefined>()
  const pendingStyle=useRef<number|undefined>(undefined)
  const current=w.state.running?.preview??w.doc
  const text=useMemo(()=>plain(current.runs),[current.runs])
  useLayoutEffect(()=>{
    let touchInput=false
    const editor=new EditorView({
      parent:parent.current!,
      state:EditorState.create({
        doc:w.text,
        extensions:[
          EditorView.lineWrapping,spans,lock.of(editing(w.busy)),spellcheck.of(spelling(w.prefs.spellcheck)),
          EditorState.phrases.of(translations),placeholder('在这里写下故事的第一句话…'),
          search({top:true}),keymap.of([...searchKeymap,...defaultKeymap.filter(k=>!k.key?.includes('Enter')||k.key==='Enter')]),
          EditorView.domEventObservers({
            // Some browsers send a plain MouseEvent for a long press, even after touchend.
            pointerdown(e){touchInput=e.pointerType==='touch'},
            touchstart(){touchInput=true},
            keydown(){touchInput=false},
          }),
          EditorView.domEventHandlers({
            contextmenu(e,v){
              if(touchInput||e.pointerType==='touch')return false
              if(w.busy||(e.ctrlKey||e.metaKey)!==w.prefs.swapMenu)return false
              e.preventDefault()
              if(v.state.selection.main.empty){
                const pos=v.posAtCoords({x:e.clientX,y:e.clientY})
                if(pos!=null)v.dispatch({selection:{anchor:pos}})
              }
              setMenu({x:e.clientX,y:e.clientY})
              return true
            },
            click(e){
              const token=(e.target as HTMLElement).closest<HTMLElement>('[data-token]')
              if(token){w.show('probabilities',{key:token.dataset.token});return true}
              return false
            },
          }),
          EditorView.updateListener.of(update=>{
            const {from,to}=update.state.selection.main
            const own=update.transactions.some(t=>t.annotation(internal))
            if(update.docChanged&&!own&&!w.busy){
              const before=w.doc,initial=storyStep(before)===0
              const changes:ReturnType<typeof editChange>[]=[]
              update.changes.iterChanges((a,b,_c,_d,insert)=>{
                changes.unshift(editChange(before.runs,a,b,insert.toString(),initial,pendingStyle.current))
              })
              const typed=update.transactions.some(t=>t.isUserEvent('input.type')||t.isUserEvent('delete.backward')||t.isUserEvent('delete.forward'))
              w.setDoc(commit(before,changes,{kind:'edit',label:initial?'起始文本':'手动编辑'},typed))
            }
            if(!own&&update.selectionSet&&!update.docChanged&&pendingStyle.current!==undefined){
              pendingStyle.current=undefined;setTypingStyle(undefined)
            }
            if((update.selectionSet||update.docChanged)&&!w.busy&&
              (from!==w.state.selection.from||to!==w.state.selection.to))w.update({selection:{from,to}})
          }),
        ],
      }),
    })
    view.current=editor
    w.editor={
      focus:()=>editor.focus(),
      select:(from,to=from)=>{
        const max=editor.state.doc.length
        const anchor=clamp(from,0,max),head=clamp(to,0,max)
        editor.dispatch({selection:EditorSelection.single(anchor,head),effects:EditorView.scrollIntoView(head,{y:'nearest',yMargin:40})})
      },
      insert:(value)=>{
        if(w.busy)return
        editor.dispatch({...editor.state.replaceSelection(value),scrollIntoView:true,userEvent:'input'})
        editor.focus()
      },
      selected:()=>{ const {from,to}=editor.state.selection.main;return {from,to} },
      find:()=>{editor.focus();openSearchPanel(editor)},
      format:(mask)=>{
        if(w.busy)return
        const range=editor.state.selection.main
        if(range.empty){
          pendingStyle.current=mask?(pendingStyle.current??0)^mask:0
          setTypingStyle(pendingStyle.current)
        }else w.setDoc(format(w.doc,range,mask))
        editor.focus()
      },
    }
    return ()=>{view.current=undefined;w.editor=undefined;editor.destroy()}
  },[w])
  const prefs=w.prefs
  const last=w.state.last
  const busy=w.busy
  const mode=w.settings.mode
  useLayoutEffect(()=>{
    const editor=view.current
    if(!editor)return
    const previous=editor.state.doc.toString()
    const effects:StateEffect<unknown>[]=[updateMarks.of(markRuns(current.runs,w))]
    if(locked.current!==busy){effects.push(lock.reconfigure(editing(busy)));locked.current=busy}
    if(spell.current!==prefs.spellcheck){effects.push(spellcheck.reconfigure(spelling(prefs.spellcheck)));spell.current=prefs.spellcheck}
    if(busy&&prefs.alwaysScroll&&w.state.running?.preview){
      const action=w.state.running.action
      if('from' in action)effects.push(EditorView.scrollIntoView(Math.min(text.length,action.from+w.state.running.partial.length),{y:'nearest',yMargin:30}))
    }
    editor.dispatch({changes:previous===text?undefined:difference(previous,text),effects,annotations:internal.of(true)})
  },[w,current,text,prefs.speech,prefs.inlineProbabilities,prefs.spellcheck,prefs.alwaysScroll,last,busy,mode])
  const selected=w.state.selection
  const anySelection=selected.from!==selected.to&&selected.to<=length(w.doc.runs)
  return <>
    <div className="editor-frame" onPointerLeave={()=>setHover(undefined)} onPointerOver={e=>{
      const v=view.current
      if(!v||e.pointerType!=='mouse'||e.buttons||busy||!prefs.paragraphTools)return
      const el=(e.target as Element).closest<HTMLElement>('.cm-line')
      if(!el)return
      const line=v.state.doc.lineAt(v.posAtDOM(el))
      if(!line.text.trim()){setHover(undefined);return}
      const top=el.getBoundingClientRect().top-e.currentTarget.getBoundingClientRect().top+parseFloat(getComputedStyle(el).paddingTop)
      if(hover?.from!==line.from||hover.top!==top||hover.doc!==w.doc)setHover({from:line.from,to:line.to,top,doc:w.doc})
    }}>
      <div ref={parent} className={'editor'+(prefs.colorOrigins?' colors':'')+(prefs.indent?' indent':'')}/>
      {hover&&hover.doc===w.doc&&prefs.paragraphTools&&!busy&&!menu&&<IconButton label="改写这一段" icon={WandSparkles} size={16}
        className="line-wand" style={{top:hover.top}} onMouseDown={e=>e.preventDefault()}
        onClick={()=>w.show('tool',{range:{from:hover.from,to:hover.to}})}/>}
    </div>
    {typingStyle!==undefined&&typingStyle>0&&<button className="typing-style" onClick={()=>w.editor?.format(0)}>
      {Object.entries(styles).filter(([,value])=>value&typingStyle).map(([key])=>({bold:'粗体',italic:'斜体',underline:'下划线',strike:'删除线'}[key])).join(' · ')} <X size={13}/>
    </button>}
    {menu&&!busy&&<EditorMenu pos={menu} close={()=>setMenu(undefined)}/>}
    {anySelection&&!busy&&!menu&&<SelectionTools range={selected}/>}
  </>
}
function SelectionTools({range}:{range:SelectionRange}){
  const w=useStudio()
  const text=w.text.slice(range.from,range.to)
  return <div className="selection-tools" onMouseDown={e=>e.preventDefault()}>
    <span>已选 {Array.from(text).length} 字</span>
    <button onClick={()=>w.show('tool',{range})}><WandSparkles size={15}/>改写</button>
    <IconButton icon={BookOpenText} label="选段加入设定集" size={16} onClick={()=>w.show('lore',{key:'new',text})}/>
    <IconButton icon={Camera} size={16} label="选段截图" onClick={()=>w.show('screenshot',{text})}/>
    <IconButton icon={Mic2} size={16} label="朗读选段" onClick={()=>w.speak?.(text)}/>
    <IconButton icon={X} size={15} label="取消选区" onClick={()=>w.editor?.select(range.to)}/>
  </div>
}
