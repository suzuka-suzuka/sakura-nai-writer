import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AudioLines, BookMarked, Bold, ChartColumn, ChevronDown, CircleCheck, Clock3, CloudOff, Download, Ellipsis, Eye, FilePenLine, Focus, GitBranch, Heart, History, ImagePlus, Italic, Keyboard, ListTree, Maximize, MessageSquareText, Minimize, PanelLeftOpen, PanelRightOpen, PenLine, Redo2, RefreshCw, Search, Settings, Sparkles, Square, Strikethrough, TextQuote, Trash2, Underline, Undo2, WandSparkles, type LucideIcon } from 'lucide-react'
import { storyStep, styles } from '../core/manuscript'
import { characterCount, fmt } from '../core/utils'
import { coverUrl } from '../core/examples'
import { inputLimit, modelName } from '../core/models'
import type { InputMode } from '../core/adventure'
import type { ModalKind } from '../studio'
import { Button, IconButton, Select, useCounts, useDismiss, useStudio } from './common'
import { Editor, openTool } from './Editor'
import { Reader } from './Reader'

function More({close}:{close:()=>void}){
  const w=useStudio(), ref=useDismiss(close)
  const items:[LucideIcon,string,ModalKind][]=[
    [FilePenLine,'故事信息','details'],[ListTree,'段落导航','outline'],[ChartColumn,'故事统计','stats'],[GitBranch,'历史与分支','history'],
    [Eye,'上下文预览','context'],[TextQuote,'分词器','tokenizer'],[Download,'导出故事','export'],[Keyboard,'快捷键','help'],[Settings,'用户设置','settings'],
  ]
  return <div ref={ref} className="popover more-menu">
    {items.map(([Icon,label,type])=><button key={type} onClick={()=>{close();w.show(type)}}><Icon/>{label}</button>)}
    <button onClick={()=>{close();w.patch({favorite:!w.story.favorite})}}><Heart/>{w.story.favorite?'取消收藏':'收藏故事'}</button>
    <hr/><button className="danger-text" onClick={()=>{close();void w.trash(w.story.id).catch(w.fail)}}><Trash2/>移到回收站</button>
  </div>
}
export function TopBar({left,right,toggleLeft,toggleRight}:{left:boolean;right:boolean;toggleLeft:()=>void;toggleRight:()=>void}){
  const w=useStudio()
  const [more,setMore]=useState(false)
  const focus=w.state.focus
  const saving=w.state.saving
  const enabled=!w.busy
  const controls:[LucideIcon,string,number][]=[[Bold,'粗体 · Ctrl B',styles.bold],[Italic,'斜体 · Ctrl I',styles.italic],[Underline,'下划线 · Ctrl U',styles.underline],[Strikethrough,'删除线 · Ctrl D',styles.strike]]
  return <div className="top-bar bar">
    {!focus&&<IconButton icon={PanelLeftOpen} label="打开书库" className={left?'drawer-toggle':''} onClick={toggleLeft}/>}
    <button className={'save-status '+saving} title={w.state.saveError||'保存到本地 · Ctrl S'} onClick={()=>void w.flush()}>
      {saving==='failed'?<CloudOff size={15}/>:saving==='saved'?<CircleCheck size={15}/>:<Clock3 size={15}/>}
      <span>{saving==='failed'?'保存失败':saving==='saved'?'已保存':saving==='dirty'?'待保存':'保存中'}</span>
    </button>
    <span className="mobile-title">{w.story.title||'未命名故事'}</span>
    <div className="formatting" onMouseDown={e=>e.preventDefault()}>
      {controls.map(([Icon,label,mask])=><IconButton key={mask} icon={Icon} label={label} size={17} disabled={!enabled} onClick={()=>w.editor?.format(mask)}/>)}
      <span className="rule"/>
      <IconButton icon={Search} label="查找与替换 · Ctrl F" size={17} onClick={()=>w.editor?.find()}/>
      <IconButton icon={w.state.speech?Square:AudioLines} active={w.state.speech} label={w.state.speech?'停止朗读':'朗读正文'} size={18}
        onClick={()=>w.speak?.(w.text.slice(w.state.selection.from,w.state.selection.to)||w.text)}/>
    </div>
    <div className="row top-end">
      <IconButton icon={Download} label="导出故事" className="desktop-action" size={18} onClick={()=>w.show('export')}/>
      <IconButton icon={focus?Minimize:Maximize} label={focus?'退出专注模式':'专注模式'} size={17} onClick={()=>w.update({focus:!focus,drawer:null})}/>
      <div className="anchor">
        <IconButton icon={Ellipsis} label="更多故事操作" onClick={()=>setMore(!more)}/>
        {more&&<More close={()=>setMore(false)}/>}
      </div>
      {!focus&&<IconButton icon={PanelRightOpen} label="打开故事设置" className={right?'drawer-toggle':''} onClick={toggleRight}/>}
    </div>
  </div>
}
function ManuscriptTitle(){
  const w=useStudio()
  const cover=w.prefs.showCover?coverUrl(w.story.cover):''
  return <div className={'manuscript-title'+(cover?' has-cover':'')}>
    {cover&&<img src={cover} className="banner" alt=""/>}
    <div className="title-shell">
      <div className="title-row">
        <input type="text" size={1} value={w.story.title} aria-label="故事标题" placeholder="未命名故事"
          style={{width:Math.max(3,Math.min(Array.from(w.story.title||'未命名故事').reduce((n,c)=>n+(/[\x20-\x7E]/.test(c)?.65:1.04),0)+.75,32))+'em'}}
          onChange={e=>w.patch({title:e.target.value})} onKeyDown={e=>{if(e.key==='Enter')w.editor?.focus()}}/>
        <IconButton icon={Sparkles} label="生成或选择标题" size={18} onClick={()=>w.show('title')}/>
      </div>
      <IconButton label={cover?'更换封面':'添加封面'} icon={ImagePlus} className="cover-control" size={17} onClick={()=>w.show('details')}/>
    </div>
  </div>
}
function QuickInput({submitRef}:{submitRef:React.MutableRefObject<(()=>void)|undefined>}){
  const w=useStudio()
  const adventure=w.settings.mode==='adventure'
  const [mode,setMode]=useState<InputMode>(adventure?'do':'story')
  const [input,setInput]=useState('')
  const send=()=>{
    if(w.busy)return
    if(!input.trim()){void w.continue();return}
    if(!w.requestConnection())return
    void w.submit(input,mode)
    setInput('')
  }
  useLayoutEffect(()=>{
    submitRef.current=send
    w.sendInput=send
    return ()=>{w.sendInput=undefined;submitRef.current=undefined}
  })
  return <div className="quick-input">
    <Select label="输入方式" value={mode} onChange={v=>setMode(v as InputMode)}
      options={[['do','行动'],['say','说话'],['story','正文'],['instruct','指令']]}/>
    <textarea aria-label="输入内容" rows={1} value={input} placeholder={mode==='do'?'你打算做什么？':mode==='say'?'你想说什么？':mode==='story'?'输入一段正文…':'告诉 AI 下一步怎么写…'}
      onChange={e=>setInput(e.target.value)} disabled={w.busy}
      onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation();send()}}}/>
    {!adventure&&<IconButton label="收起输入框" icon={ChevronDown} size={16} onClick={()=>w.preferences({showInput:false})}/>}
  </div>
}
function ToolsMenu({close}:{close:()=>void}){
  const w=useStudio(),ref=useDismiss(close)
  const tools:[LucideIcon,string,()=>void][]=[
    [WandSparkles,'写作工具箱',()=>openTool(w)],[PenLine,'从光标处续写',()=>void w.continue(true)],
    [MessageSquareText,'写作指令',()=>w.show('inspiration',{key:'instruction'})],[Sparkles,'读者点评与灵感',()=>w.show('inspiration',{key:'comment'})],
    [TextQuote,w.prefs.showInput?'收起输入框':'显示输入框',()=>w.preferences({showInput:!w.prefs.showInput})],
    [Focus,'查看 Token 概率',()=>w.show('probabilities')],[Search,'查找与替换',()=>w.editor?.find()],
  ]
  return <div className="popover tools-menu" ref={ref}>
    {tools.map(([Icon,label,act])=><button key={label} onClick={()=>{close();act()}}><Icon/>{label}</button>)}
  </div>
}
function BottomBar(){
  const w=useStudio()
  const [tools,setTools]=useState(false)
  const quick=w.prefs.showInput||w.settings.mode==='adventure'
  const submitRef=useRef<(()=>void)|undefined>(undefined)
  const doc=w.doc,text=w.text
  const {counts,err}=useCounts([text],w.settings.model)
  const characters=useMemo(()=>characterCount(text),[text])
  const node=doc.nodes[doc.current]
  const count=useMemo(()=>storyStep(doc),[doc])
  const budget=inputLimit(w.settings,w.endpoint)
  const busy=w.busy
  return <div className="bottom-bar">
    <div className="bottom-inner">
      <Reader/>
      <div className="status-line">
        <button title="查看故事统计" onClick={()=>w.show('stats')}><ChartColumn size={14}/>{fmt(characters)} 字</button>
        <span className="dot"/>
        <button className="context-mini" title={err||'正文 Token 数 / 上下文上限 · 点击查看完整上下文'} onClick={()=>w.show('context')}>
          {err?'词表加载失败':counts.length?fmt(counts[0])+' / '+fmt(budget)+' tokens':'计算中…'}
          <span className="mini-gauge"><i style={{width:Math.min(100,(counts[0]??0)/budget*100)+'%'}}/></span>
        </button>
        {busy?<span className="busy-mark"><i/>{w.state.running?.partial?'正在生成':'等待响应'}</span>:
          <button className="mobile-model" onClick={()=>w.update({drawer:'right',panel:'story'})}>{modelName(w.settings.model)}<ChevronDown size={13}/></button>}
      </div>
      {quick&&<QuickInput key={w.settings.mode} submitRef={submitRef}/>}
      <div className="main-controls">
        <div className="control-strip">
          <button className="control-label lore-button" title="设定集" onClick={()=>w.show('lore')}><BookMarked size={18}/><span>设定集</span></button>
          <div className="anchor">
            <button className="control-label" aria-label="写作工具" title="写作工具" onClick={()=>setTools(!tools)}>
              <WandSparkles size={18}/><span>工具</span><ChevronDown size={13}/>
            </button>
            {tools&&<ToolsMenu close={()=>setTools(false)}/>}
          </div>
          <div className="history-actions">
            <IconButton icon={Undo2} label="撤销 · Ctrl Z" disabled={busy||!node.parent} onClick={()=>w.undo()}/>
            <IconButton icon={Redo2} label="重做 · Ctrl Y" disabled={busy||!node.preferred} onClick={()=>w.redo()}/>
            <button className="history-count" aria-label="历史与分支" title={'历史与分支 · 当前路径生成 '+count+' 次'} onClick={()=>w.show('history')}><History size={17}/>{count}</button>
            <span className="rule"/>
            <IconButton icon={RefreshCw} label="重试 · Alt R" disabled={busy||!node.operation} onClick={()=>void w.retry()}/>
          </div>
        </div>
        {busy?<Button icon={Square} variant="danger" className="write-button" onClick={()=>w.stop()}>停止</Button>:
          <Button className="write-button" variant="primary" icon={Sparkles} title="续写 · Ctrl Enter"
            onClick={()=>quick?submitRef.current?.():void w.continue()}>{quick?'发送':'续写'}<kbd>Ctrl ↵</kbd></Button>}
      </div>
    </div>
  </div>
}
export function Workspace(){
  const w=useStudio()
  return <>
    {w.state.saveError&&<div role="alert" className="save-warning">{w.state.saveError}<button onClick={()=>w.show('export')}>导出故事</button></div>}
    <div className="writing-surface" key={w.story.id}>
      <div className="writing-scroll scroll">
        <ManuscriptTitle/>
        <div className="prose-wrap">
          <Editor/>
        </div>
      </div>
      <BottomBar/>
    </div>
  </>
}
