import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type TouchEvent } from 'react'
import { palettes } from '../core/models'
import { lightColor } from '../files/theme'
import { styles } from '../core/manuscript'
import { useStudio, Toast } from './common'
import { Library } from './Library'
import { Options } from './Options'
import { TopBar, Workspace } from './Workspace'
import { useSpeech } from './speech'

const Layers=lazy(()=>import('./Layers').then(m=>({default:m.Layers})))

export const bindings:Record<string,[string,string]>={
  write:['续写','Ctrl+Enter'],inline:['在光标处续写','Ctrl+Shift+Enter'],retry:['重试','Alt+R'],
  undo:['撤销','Ctrl+Z'],redo:['重做','Ctrl+Y'],save:['保存','Ctrl+S'],find:['查找替换','Ctrl+F'],focus:['专注模式','Alt+W'],
  lore:['设定集','Ctrl+Shift+L'],context:['上下文','Ctrl+Shift+K'],history:['历史分支','Alt+Shift+Y'],stop:['停止生成','Escape'],
  left:['开关书库','Alt+Q'],right:['开关故事设置','Alt+E'],editor:['聚焦正文','Alt+F'],quick:['聚焦输入框','Alt+G'],
  input:['开关输入框','Alt+J'],color:['切换来源着色','Alt+H'],spell:['开关拼写检查','Alt+C'],new:['新建故事','Alt+N'],
  tokenizer:['分词器','Alt+T'],probabilities:['候选词概率','Ctrl+Alt+T'],inlineProbs:['切换正文候选词','Alt+Shift+E'],
  resetTheme:['恢复默认主题','Alt+Shift+P'],trash:['移到回收站','Alt+Shift+Delete'],mute:['停止朗读','Alt+Shift+T'],
  scripts:['用户脚本','Alt+X'],
  bold:['粗体','Ctrl+B'],italic:['斜体','Ctrl+I'],underline:['下划线','Ctrl+U'],strike:['删除线','Ctrl+D'],
}
export const aliases:Record<string,string>={
  'Ctrl+Shift+Z':'redo','Alt+S':'write','Alt+Z':'undo','Alt+Y':'redo','Alt+K':'context','Alt+L':'lore',
}
export function keyName(e:KeyboardEvent){
  return [e.ctrlKey||e.metaKey?'Ctrl':'',e.altKey?'Alt':'',e.shiftKey?'Shift':'',e.key.length===1?e.key.toUpperCase():e.key].filter(Boolean).join('+')
}
function useShortcut(setLeft:React.Dispatch<React.SetStateAction<boolean>>,setRight:React.Dispatch<React.SetStateAction<boolean>>){
  const w=useStudio()
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{
      if(e.isComposing||e.keyCode===229||e.defaultPrevented||!w.state.ready||w.state.layers.length||w.state.reading)return
      const el=e.target as HTMLElement
      const name=keyName(e)
      if(el.closest('[role="combobox"][aria-expanded="true"]'))return
      if(name==='Escape'&&w.state.drawer){e.preventDefault();w.update({drawer:null});return}
      if(name==='Escape'&&!w.busy&&w.state.focus){e.preventDefault();w.update({focus:false});return}
      if(el.closest('textarea, input, select')&&name!=='Ctrl+S'&&name!=='Escape'&&!e.altKey)return
      const command=Object.keys(bindings).find(k=>(w.prefs.hotkeys[k]??bindings[k][1])===name)??aliases[name]
      if(!command)return
      e.preventDefault()
      if(e.repeat||w.busy&&!['stop','save','mute'].includes(command))return
      switch(command){
        case 'write':if(w.sendInput)w.sendInput();else void w.continue();break
        case 'inline':void w.continue(true);break
        case 'retry':void w.retry();break
        case 'undo':w.undo();break
        case 'redo':w.redo();break
        case 'save':void w.flush().then(ok=>{if(ok)w.notify('已保存到本地')});break
        case 'find':w.editor?.find();break
        case 'focus':w.update({focus:!w.state.focus,drawer:null});break
        case 'left':case 'right':{
          const overlay=window.innerWidth<(command==='left'?1100:810)
          w.update({focus:false,drawer:overlay&&w.state.drawer!==command?command:null})
          if(!overlay)(command==='left'?setLeft:setRight)(shown=>!shown)
          break
        }
        case 'editor':w.update({drawer:null});w.editor?.focus();break
        case 'quick':
          w.update({drawer:null})
          if(w.settings.mode!=='adventure')w.preferences({showInput:true})
          requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.quick-input textarea')?.focus())
          break
        case 'input':w.preferences({showInput:!w.prefs.showInput});break
        case 'color':w.preferences({colorOrigins:!w.prefs.colorOrigins});break
        case 'spell':w.preferences({spellcheck:!w.prefs.spellcheck});break
        case 'inlineProbs':w.preferences({logprobs:w.prefs.logprobs||5,inlineProbabilities:!w.prefs.inlineProbabilities});break
        case 'mute':w.stopSpeech?.();break
        case 'resetTheme':w.preferences({theme:'midnight'});break
        case 'trash':void w.trash(w.story.id).catch(w.fail);break
        case 'lore':case 'context':case 'history':case 'scripts':case 'tokenizer':case 'probabilities':case 'new':w.show(command);break
        case 'stop':w.stop();break
        default:if(Object.hasOwn(styles,command))w.editor?.format(styles[command as keyof typeof styles])
      }
    }
    const onHide=()=>{if(document.visibilityState==='hidden')void w.flush()}
    const onExit=(e:BeforeUnloadEvent)=>{
      if(w.state.saving!=='saved' || w.busy){
        void w.flush()
        e.preventDefault()
        e.returnValue=true
      }
    }
    document.addEventListener('keydown',onKey,true)
    document.addEventListener('visibilitychange',onHide)
    window.addEventListener('beforeunload',onExit)
    return ()=>{
      document.removeEventListener('keydown',onKey,true)
      document.removeEventListener('visibilitychange',onHide)
      window.removeEventListener('beforeunload',onExit)
    }
  },[w,setLeft,setRight])
}
export function App(){
  const w=useStudio(),{ready,layers,focus,drawer}=w.state,p=w.prefs
  const [left,setLeft]=useState(true),[right,setRight]=useState(true)
  const [narrow,setNarrow]=useState(window.innerWidth<1100)
  const [mobile,setMobile]=useState(window.innerWidth<810)
  const swipe=useRef<{x:number;y:number;id:number;time:number}|null>(null)
  const swipeStart=(event:TouchEvent)=>{
    swipe.current=null
    if(!p.swipePanels||!narrow||focus||layers.length||event.touches.length!==1)return
    const target=event.target as HTMLElement
    if(target.closest('textarea,input,select,.cm-panel,[role="slider"],[role="combobox"],[role="listbox"],.selection-tools'))return
    const t=event.touches[0]
    if(!drawer&&t.clientX>25&&(!mobile||t.clientX<window.innerWidth-25))return
    swipe.current={x:t.clientX,y:t.clientY,id:t.identifier,time:event.timeStamp}
  }
  const swipeEnd=(event:TouchEvent)=>{
    const start=swipe.current
    swipe.current=null
    if(!start||event.touches.length||event.timeStamp-start.time>850||layers.length)return
    const point=Array.from(event.changedTouches).find(t=>t.identifier===start.id)
    if(!point)return
    const dx=point.clientX-start.x,dy=point.clientY-start.y
    if(Math.abs(dx)<48||Math.abs(dx)<Math.abs(dy)*1.7)return
    if(drawer){
      if(drawer==='left'?dx<0:dx>0)w.update({drawer:null})
    }else if(start.x<=25&&dx>0)w.update({drawer:'left'})
    else if(mobile&&start.x>=window.innerWidth-25&&dx<0)w.update({drawer:'right'})
  }
  useEffect(()=>{
    const resize=()=>{
      setNarrow(window.innerWidth<1100);setMobile(window.innerWidth<810)
      if(window.innerWidth>=1100||window.innerWidth>=810&&w.state.drawer==='right')w.update({drawer:null})
    }
    window.addEventListener('resize',resize)
    return ()=>window.removeEventListener('resize',resize)
  },[w])
  useEffect(()=>{document.title=(w.story.title||'未命名故事')+' · Sakura Writer'},[w.story.title])
  useShortcut(setLeft,setRight)
  useSpeech()
  if(!ready)return <div className="splash"><img width="44" src="./sakura.svg" alt=""/>正在打开书库…</div>
  const palette=p.theme==='custom'?p.palette:palettes[p.theme]
  const light=p.theme==='custom'&&lightColor(palette.canvas)
  const vars={
    ...Object.fromEntries(Object.entries(palette).map(([k,v])=>['--'+k,v])),
    ...(p.theme==='custom'?{'--on-accent':lightColor(palette.accent)?'#1c1520':'#ffffff'}:{}),
    '--font-size':p.fontSize+'px','--line-height':p.lineHeight,'--gap':p.paragraphGap+'em','--measure':p.width+'px',
    '--prose':p.font==='serif'?'var(--serif)':p.font==='sans'?'var(--sans)':p.font==='mono'?'ui-monospace, Consolas, monospace':p.customFont||'var(--serif)',
  } as CSSProperties
  const leftVisible=!focus&&(narrow?drawer==='left':left)
  const rightVisible=!focus&&(mobile?drawer==='right':right)
  const toggleLeft=()=>narrow?w.update({drawer:drawer==='left'?null:'left'}):setLeft(!left)
  const toggleRight=()=>mobile?w.update({drawer:drawer==='right'?null:'right'}):setRight(!right)
  return <div className={'app theme-'+p.theme+(light?' theme-paper':'')+(focus?' focus':'')+(p.typewriter?' typewriter':'')} style={vars}
    onTouchStart={swipeStart} onTouchEnd={swipeEnd} onTouchCancel={()=>{swipe.current=null}}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()}}
    onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();if(!layers.length)void w.importStories(Array.from(e.dataTransfer.files))}}}>
    {drawer&&<button aria-label="关闭侧栏" className="drawer-shade" onClick={()=>w.update({drawer:null})}/>}
    <aside className={'left-panel side'+(leftVisible?' visible':'')} aria-label="书库" inert={!leftVisible}>
      <Library collapse={toggleLeft}/>
    </aside>
    <main className="workspace">
      <TopBar left={leftVisible} right={rightVisible} toggleLeft={toggleLeft} toggleRight={toggleRight}/>
      <Workspace/>
    </main>
    <aside className={'right-panel side'+(rightVisible?' visible':'')} aria-label="故事设置" inert={!rightVisible}>
      <Options collapse={toggleRight}/>
    </aside>
    {(!!layers.length||!!w.state.reading)&&<Suspense fallback={<div className="toast">正在加载工具…</div>}><Layers/></Suspense>}
    {!layers.length&&<Toast/>}
  </div>
}
