import { useState } from 'react'
import { ArrowDownToLine, Check, ChevronLeft, ChevronRight, Copy, Mic2, Plus, RefreshCw, Sparkles, Square, Trash2 } from 'lucide-react'
import { modelName } from '../core/models'
import { characterCount, clamp, fmt, unique } from '../core/utils'
import type { Operation, SelectionRange, ToolKind } from '../core/types'
import { Button, Field, IconButton, Modal, Slider, Tabs, Toggle, useCounts, useStudio } from './common'

function CopyText({text}:{text:string}){
  const w=useStudio()
  return <IconButton label="复制结果" icon={Copy} disabled={!text}
    onClick={()=>void navigator.clipboard.writeText(text).then(()=>w.notify('已复制')).catch(w.fail)}/>
}
function Generate({onClick,again=false,disabled=false,active=false,label='生成'}:{
  onClick:()=>void;again?:boolean;disabled?:boolean;active?:boolean;label?:string
}){
  const w=useStudio()
  return active?<Button variant="danger" icon={Square} onClick={()=>w.stop()}>停止</Button>:
    <Button variant={again?'normal':'primary'} icon={again?RefreshCw:Sparkles} disabled={w.busy||disabled} onClick={onClick}>{again?'重新生成':label}</Button>
}
function Result({text,running,onChange}:{text:string;running:boolean;onChange:(text:string)=>void}){
  const w=useStudio()
  return <Field label={running?'生成中…':'生成结果'} className="writing-result" aside={<div className="row">
    <small>{fmt(characterCount(text))} 字</small>
    <IconButton label="朗读结果" icon={Mic2} disabled={!text||running} onClick={()=>w.speak?.(text)}/>
    <CopyText text={text}/>
  </div>}>
    <textarea aria-label="生成结果" rows={6} readOnly={running} placeholder={running?'等待模型回复…':'可以在应用之前调整结果'} value={text}
      ref={el=>{if(el&&running)el.scrollTop=el.scrollHeight}}
      onChange={e=>onChange(e.target.value)}/>
  </Field>
}
const modes:[ToolKind,string][]=[['rewrite','重写'],['expand','扩写'],['condense','精简'],['transform','调整风格'],['custom','自定义']]
type Attempt={action:Operation;text:string}
export function ToolDialog({initial,range,instruction=''}:{initial?:string;range:SelectionRange;instruction?:string}){
  const w=useStudio(),text=w.text
  const [kind,setKind]=useState<ToolKind>(modes.find(([key])=>key===initial)?.[0]??'rewrite')
  const [hint,setHint]=useState(instruction)
  const [strength,setStrength]=useState(5)
  const [results,setResults]=useState<Attempt[]>([])
  const [index,setIndex]=useState(0)
  const result=results[index]
  const from=clamp(range.from,0,text.length),to=clamp(range.to,from,text.length)
  const source=text.slice(from,to)
  const {counts}=useCounts([source],w.settings.model)
  const running=w.state.running
  const inProgress=!!running&&modes.some(([mode])=>mode===running.action.kind)
  const custom=kind==='transform'||kind==='custom'
  function switchKind(value:string){
    setKind(value as ToolKind)
    if(value!==kind)setHint('')
  }
  async function generate(){
    const action={kind,from,to,instruction:custom?hint:undefined,strength}
    const result=await w.perform(action,w.doc,true)
    if(result){setResults([{action,text:result},...results].slice(0,20));setIndex(0)}
  }
  return <Modal width="wide" title="写作工具箱" subtitle={modelName(w.settings.model)+' · 先预览结果，采用后在历史中保留原稿。'}
    onClose={()=>{if(inProgress)w.stop();w.close()}}
    footer={<>
      {results.length>1&&<div className="row attempt-switch">
        <IconButton icon={ChevronLeft} label="上一份结果" disabled={index===results.length-1||inProgress} onClick={()=>setIndex(index+1)}/>
        <small>{results.length-index} / {results.length}</small>
        <IconButton icon={ChevronRight} label="下一份结果" disabled={!index||inProgress} onClick={()=>setIndex(index-1)}/>
      </div>}
      <span className="grow"/>
      <Generate active={inProgress} again={!!result} disabled={!source||custom&&!hint.trim()} onClick={()=>void generate()}/>
      {result&&<Button variant="primary" icon={Check} disabled={w.busy||!result.text}
        onClick={()=>w.applyTool(result.action,result.text)}>替换选段</Button>}
    </>}>
    <div className="stack">
      <Tabs active={kind} className="segmented write-tabs" items={modes} onChange={switchKind}/>
      {custom&&<Field label={kind==='transform'?'风格方向':'写作要求'}>
        <textarea aria-label="写作要求" rows={2} value={hint} onChange={e=>setHint(e.target.value)} placeholder={kind==='transform'?'例如，增加紧张感，改成第一人称':'例如，改写为一段不可靠的目击者证词'}/>
        {kind==='transform'&&<>
          <div className="chips">{['悬疑','幽默','更细腻','更简练','第一人称','第三人称','增加对话'].map(item=>
            <button key={item} onClick={()=>setHint(unique([hint,item]).join('，'))}>{item}</button>)}</div>
          <Slider label="变化强度" min={1} max={10} value={strength} onChange={setStrength}/>
        </>}
      </Field>}
      <Field label="原文" aside={<small>{fmt(characterCount(source))} 字 · {counts[0]??'…'} tokens</small>}>
        <div className="sample tool-source">{source||'请先选择要修改的文字'}</div>
      </Field>
      {(inProgress||result)&&<Result text={inProgress?running!.partial:result.text} running={inProgress}
        onChange={text=>setResults(results.map((item,i)=>index===i?{...item,text}:item))}/>}
      {result&&!inProgress&&<small>当前预览来自「{modes.find(([key])=>key===result.action.kind)?.[1]}」{result.action.instruction?' · '+result.action.instruction:''}</small>}
    </div>
  </Modal>
}

type InspirationKind='instruction'|'summary'|'comment'|'brainstorm'
const items:[InspirationKind,string][]=[['instruction','写作指令'],['comment','读者点评'],['brainstorm','情节灵感'],['summary','故事摘要']]
export function Inspiration({initial}:{initial?:string}){
  const w=useStudio()
  const [tab,setTab]=useState<InspirationKind>(items.find(([key])=>key===initial)?.[0]??'instruction')
  const [instructions,setInstructions]=useState({instruction:'',brainstorm:'',comment:'',summary:''})
  const [answers,setAnswers]=useState<Partial<Record<InspirationKind,string>>>({})
  const [inline,setInline]=useState(false)
  const [location]=useState(()=>w.editor?.selected().from??w.state.selection.from)
  const position=inline?location:w.text.length
  const [applied,setApplied]=useState<Operation>()
  const hint=instructions[tab],output=answers[tab]||''
  const running=w.state.running
  const active=!!running&&(running.action.kind==='instruct'||items.some(([key])=>key===running.action.kind))
  const needInstruction=tab==='instruction'
  const disabled=w.busy||!output.trim()
  function setAnswer(text:string){setAnswers({...answers,[tab]:text})}
  const setHint=(text:string)=>setInstructions({...instructions,[tab]:text})
  async function generate(){
    const action=tab==='instruction'?{kind:'instruct' as const,from:position,to:position,instruction:hint.trim()}:{kind:tab,instruction:hint.trim()}
    const value=await w.perform(action,w.doc,true)
    if(value){
      if(action.kind==='instruct')setApplied(action)
      setAnswer(value)
    }
  }
  function insertInstruction(){
    w.closeAll()
    const text=hint.trim().replace(/\s*\n+\s*/g,' ')
    const prefix=position>0&&w.text[position-1]!=='\n'?'\n':''
    const suffix=w.text[position]==='\n'?'':'\n'
    w.editor?.select(position)
    w.editor?.insert(prefix+'{ '+text+' }'+suffix)
  }
  async function applySummary(replace:boolean){
    const previous=w.settings.memory
    if(replace&&previous.trim()&&!await w.ask('替换记忆？','原有记忆会被当前摘要覆盖。',{confirm:'替换',danger:true}))return
    w.configure({memory:replace?output:[previous,output].filter(Boolean).join('\n')})
    w.close();w.notify('已写入记忆')
  }
  const desc={
    instruction:'描述你希望下一段发生的事。可以先预览续写，也可以只把指令插入正文。',
    comment:'请当前模型以读者的视角回应故事。点评仅供参考，不会自动进入正文。',
    brainstorm:'请模型根据当前上下文构思几个不同方向。',
    summary:'根据本次可读到的上下文整理人物、事件和悬念。长篇故事早期段落可能已被裁剪。',
  }
  return <Modal title="写作助手" subtitle={modelName(w.settings.model)} width="wide"
    onClose={()=>{if(active)w.stop();w.close()}}
    footer={<>
      {needInstruction&&<Button icon={Plus} disabled={!hint.trim()||w.busy} variant="ghost" onClick={insertInstruction}>只插入指令</Button>}
      <span className="grow"/>
      <Generate active={active} label={needInstruction?'预览续写':'生成'+items.find(([k])=>k===tab)?.[1]} again={!!output} disabled={needInstruction&&!hint.trim()} onClick={()=>void generate()}/>
      {output&&!active&&<>
        {tab==='summary'?<>
          {w.settings.memory&&<Button disabled={disabled} onClick={()=>void applySummary(true)}>替换记忆</Button>}
          <Button variant="primary" icon={Plus} disabled={disabled} onClick={()=>void applySummary(false)}>{w.settings.memory?'追加到记忆':'写入记忆'}</Button>
        </>:tab==='instruction'&&applied?<Button icon={Check} disabled={disabled} variant="primary" onClick={()=>w.applyTool(applied,output)}>{applied.from===w.text.length?'写入文末':'写入光标处'}</Button>:
          <Button icon={ArrowDownToLine} disabled={disabled} onClick={()=>{w.closeAll();w.editor?.select(w.text.length);w.editor?.insert((w.text?'\n':'')+output)}}>追加到正文</Button>}
      </>}
    </>}>
    <div className="stack">
      <Tabs items={items} className="segmented write-tabs" active={tab} onChange={id=>{if(!w.busy)setTab(id as InspirationKind)}}/>
      <div className="hint">{desc[tab]}</div>
      <textarea aria-label="写作提示" rows={needInstruction?4:2} data-initial placeholder={needInstruction?'例如，写车厢灯熄灭的那一刻，暂时保留悬念':'可选，补充希望关注的情节、人物或限制…'} value={hint} onChange={e=>setHint(e.target.value)}/>
      {needInstruction&&location<w.text.length&&<Toggle label="在光标处插入" value={inline} help="只用光标前的文字生成，下文完整保留。" onChange={setInline}/>}
      {(active||output)&&<Result text={active?running!.partial:output} running={active} onChange={setAnswer}/>}
    </div>
  </Modal>
}
export function TitleDialog(){
  const w=useStudio()
  const [title,setTitle]=useState(w.story.title)
  const active=w.state.running?.action.kind==='title'
  async function generate(){
    const value=await w.perform({kind:'title'},w.doc,true)
    if(!value)return
    const next=value.trim().split('\n')[0].replace(/^(?:标题[：:]\s*)?[《“"「]*|[》”"」]+$/g,'').trim().slice(0,160)
    if(!next)return
    setTitle(next)
    w.patch({titles:unique([next,...w.story.titles]).slice(0,50)})
  }
  return <Modal title="故事标题" subtitle="使用当前模型生成备选标题，最多保留最近的 50 个。"
    onClose={()=>{if(active)w.stop();w.close()}}
    footer={<>
      <Generate active={active} label="生成标题" onClick={()=>void generate()}/>
      <span className="grow"/>
      <Button icon={Check} variant="primary" disabled={!title.trim()||w.busy} onClick={()=>{
        w.patch({title:title.trim(),titles:unique([w.story.title,...w.story.titles]).slice(0,50)})
        w.close()
      }}>使用标题</Button>
    </>}>
    <div className="stack">
      <input aria-label="备选标题" data-initial disabled={active} value={active?w.state.running?.partial:title} maxLength={160} onChange={e=>setTitle(e.target.value)}/>
      {!!w.story.titles.length&&<div className="stack-sm">
        <small>备选与历史标题</small>
        {w.story.titles.map(t=><div key={t} className="row">
          <button className="grow title-choice" onClick={()=>setTitle(t)}>{t}</button>
          <IconButton label="移除标题" icon={Trash2} onClick={()=>w.patch({titles:w.story.titles.filter(item=>item!==t)})}/>
        </div>)}
      </div>}
    </div>
  </Modal>
}
