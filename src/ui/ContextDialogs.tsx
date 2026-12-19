import { useEffect, useState } from 'react'
import { Check, ChevronRight, Copy, Eye, Plus, RefreshCw, Settings2, Trash2 } from 'lucide-react'
import { tokenize, type Tokens } from '../core/engine'
import { buildAttg } from '../core/story'
import { systemDefault } from '../core/context'
import { storyStep } from '../core/manuscript'
import { isDue, parseEphemeral } from '../core/lore'
import { modelName, vocabulary } from '../core/models'
import type { Ephemeral, Placement, RequestPlan } from '../core/types'
import { errorText, escaped, fmt, human } from '../core/utils'
import { Button, Field, Fold, IconButton, Modal, NumberBox, Select, Tabs, Toggle, useCounts, useStudio } from './common'

export function ContextDialog({previous}:{previous:boolean}){
  const w=useStudio()
  const [report,setReport]=useState<RequestPlan>()
  const [view,setView]=useState('text')
  const [error,setError]=useState('')
  const [showHidden,setHidden]=useState(false)
  const [attempt,setAttempt]=useState(0)
  const [past,setPast]=useState(previous)
  const story=w.story,endpoint=w.endpoint,prefs=w.prefs
  useEffect(()=>{
    let cancelled=false
    setReport(undefined)
    setError('')
    if(past)return
    const controller=new AbortController()
    void w.previewContext(controller.signal).then(result=>{if(!cancelled)setReport(result)}).catch(e=>{if(!cancelled)setError(errorText(e))})
    return ()=>{cancelled=true;controller.abort()}
  },[w,story,endpoint,prefs,attempt,past])
  const plan=past?w.state.last?.plan:report,c=plan?.context
  const text=(!showHidden?c?.redacted:undefined)??c?.text??''
  const mask=(c?.items??[]).filter(i=>i.hidden&&i.included)
  const data=plan?.body??{}
  const visibleRequest=showHidden||mask.length===0?data:{...data,...('prompt' in data?{prompt:'〔含隐藏条目〕'}:{input:'〔含隐藏条目〕'})}
  const value=view==='request'?JSON.stringify(visibleRequest,null,2):text
  return <Modal width="wide" title="上下文查看器" className="context-viewer" subtitle={past?'上次实际生成使用的上下文':'若现在从文末续写，将发送以下内容。此预览只在本地计算。'}
    footer={<>
      <Button icon={Settings2} variant="ghost" onClick={()=>w.show('placements')}>位置与预算</Button>
      <span className="grow"/>
      <Button icon={Copy} disabled={!value} onClick={()=>void navigator.clipboard.writeText(value).then(()=>w.notify('已复制')).catch(w.fail)}>复制{view==='request'?'请求':'上下文'}</Button>
    </>}>
    <div className="stack">
      <div className="row wrap apart">
        <Tabs active={view} items={[['text','完整文本'],['fields','构成明细'],['request','请求 JSON']]} className="segmented" onChange={setView}/>
        <div className="row">
          {w.state.last&&<Button variant="ghost" onClick={()=>setPast(!past)}>{past?'当前上下文':'上次请求'}</Button>}
          {!past&&<IconButton icon={RefreshCw} label="重新计算" onClick={()=>setAttempt(v=>v+1)}/>}
        </div>
      </div>
      {error?<div className="warning-text">{error}</div>:!plan||!c?<div className="empty">正在构建上下文…</div>:<>
        <div className="budget-heading">
          <div className="row apart"><b>{modelName(String(plan.body.model))}</b><span>{fmt(c.tokens)} / {fmt(c.budget)} tokens</span></div>
          <div className="origins-bar"><i style={{width:(100*c.tokens/c.budget)+'%',background:'var(--accent)'}}/></div>
          <small>已预留生成空间 · 剩余 {fmt(c.budget-c.tokens)} tokens · {plan.route}</small>
        </div>
        {c.warnings.map(note=><div className="info-box" key={note}>{note}</div>)}
        {!!mask.length&&<Toggle label="显示隐藏条目" value={showHidden} onChange={setHidden}/>}
        {view==='fields'?<div className="context-table">
          {c.items.map(row=><details key={row.id}><summary>
            <span><b>{row.name}</b><small>{row.status}{row.key&&' · '+row.key}</small></span>
            <span><small>优先级 {row.priority} · 预留 {row.reserved}</small><b>{row.tokens} / {row.original}</b></span><ChevronRight size={16}/>
          </summary><pre>{!showHidden&&row.hidden?'〔已隐藏〕':row.text||'未加入当前上下文'}</pre></details>)}
          {!!c.biases?.length&&<section className="group-card stack-sm">
            <b>生效的短语偏好</b>{c.biases.map((b,i)=><div className="row apart" key={i}>
              <span>{b.name}</span><small>{b.count} 个短语 · 强度 {b.value}</small>
            </div>)}
          </section>}
          <small>单项分词数与实际合并后总数会因分词边界、模型模板和控制标记而有所差异。</small>
        </div>:<pre className={'context-preview '+view}>{value||'（空白上下文）'}</pre>}
      </>}
    </div>
  </Modal>
}

export function PlacementFields({value:c,onChange}:{value:Placement;onChange:(c:Placement)=>void}){
  const patch=(part:Partial<Placement>)=>onChange({...c,...part})
  const units:[string,string][]=[['newline','换行'],['sentence','句子'],['token','Token']]
  return <div className="stack">
    <div className="field-grid">
      <Field label="前缀"><input aria-label="前缀" value={human(c.prefix)} onChange={e=>patch({prefix:escaped(e.target.value)})}/></Field>
      <Field label="后缀"><input aria-label="后缀" value={human(c.suffix)} onChange={e=>patch({suffix:escaped(e.target.value)})}/></Field>
      <Field label="Token 预算"><NumberBox label="Token 预算" value={c.tokenBudget} step={.01} max={1e6} onChange={tokenBudget=>patch({tokenBudget})}/></Field>
      <Field label="预留 Token"><NumberBox label="预留 Token" value={c.reservedTokens} step={.01} max={1e6} onChange={reservedTokens=>patch({reservedTokens})}/></Field>
      <Field label="插入优先级"><NumberBox label="插入优先级" value={c.budgetPriority} min={-100000} max={100000} onChange={budgetPriority=>patch({budgetPriority})}/></Field>
      <Field label="插入位置"><NumberBox label="插入位置" value={c.insertionPosition} min={-100000} max={100000} onChange={insertionPosition=>patch({insertionPosition})}/></Field>
      <Field label="插入单位"><Select label="插入单位" value={c.insertionType} options={units} onChange={v=>patch({insertionType:v as Placement['insertionType']})}/></Field>
      <Field label="最大裁剪单位"><Select label="最大裁剪单位" value={c.maximumTrimType} options={units} onChange={v=>patch({maximumTrimType:v as Placement['maximumTrimType']})}/></Field>
    </div>
    <Field label="裁剪方向"><Select label="裁剪方向" value={c.trimDirection} options={[['trimTop','从开头裁剪'],['trimBottom','从末尾裁剪'],['doNotTrim','不裁剪，放不下则跳过']]} onChange={v=>patch({trimDirection:v as Placement['trimDirection']})}/></Field>
    <small>前后缀可用 \n 表示换行。预算和预留量为 0 到 1 时按比例计算，1 表示可用的全部空间。插入位置 0 为最前，−1 为最后，−2 在倒数一个单位之前。优先级越高越先插入。</small>
  </div>
}
export function Placements(){
  const w=useStudio(),s=w.settings
  const [field,setField]=useState<keyof typeof s.placement>('story')
  return <Modal title="上下文位置与预算" subtitle="设定集条目也可以单独设置插入方式。">
    <div className="stack">
      <Tabs className="segmented" active={field} onChange={v=>setField(v as typeof field)} items={[['story','正文'],['memory','记忆'],['note','作者注']]}/>
      <PlacementFields key={field} value={s.placement[field]} onChange={value=>w.configure({placement:{...s.placement,[field]:value}})}/>
      <Button icon={Eye} onClick={()=>{w.close();if(w.state.layers.at(-1)?.kind!=='context')w.show('context')}}>预览上下文</Button>
    </div>
  </Modal>
}
export function ExpandedField({field}:{field:'memory'|'note'|'system'|'prefill'}){
  const w=useStudio()
  const [local,setLocal]=useState(w.settings[field])
  const {counts}=useCounts([local],w.settings.model)
  const title={memory:'记忆',note:'作者注',system:'系统提示',prefill:'助手预填'}[field]
  return <Modal title={title} width="wide" subtitle={(counts[0]??'…')+' tokens'} footer={<>
    <Button variant="ghost" onClick={()=>w.close()}>取消</Button>
    <Button variant="primary" icon={Check} onClick={()=>{w.configure({[field]:local});w.close()}}>应用</Button>
  </>}>
    <div className="stack">
      {field==='memory'&&buildAttg(w.settings)&&<div className="info-box">{buildAttg(w.settings)}</div>}
      <textarea data-initial className="large-text" aria-label={title} value={local} placeholder={field==='system'?systemDefault(w.settings):'输入'+title+'…'} onChange={e=>setLocal(e.target.value)}/>
      {field==='system'&&<Button onClick={()=>setLocal(systemDefault(w.settings))}>填入默认系统提示</Button>}
    </div>
  </Modal>
}
export function EphemeralDialog(){
  const w=useStudio(),step=storyStep(w.doc)
  const [source,setSource]=useState('')
  const entries=w.settings.ephemeral
  function update(id:string,patch:Partial<Ephemeral>){
    w.configure({ephemeral:entries.map(e=>e.id===id?{...e,...patch}:e)})
  }
  function add(){
    try{const next=parseEphemeral(source,step);w.configure({ephemeral:[...entries,next]});setSource('')}catch(e){w.fail(e)}
  }
  return <Modal title="临时上下文" subtitle={'当前为第 '+step+' 步，每次 AI 写入正文后增加一步。'}>
    <div className="stack">
      <Field label="新条目" help="例如 {+3~10,-2:窗外开始下雪。} 表示 3 步后启用，持续 10 步，插在倒数一个段落前。+5r~2 表示每 5 步启用 2 步，持续 0 步表示一直生效。">
        <textarea rows={2} placeholder="{+0~3,-2:输入临时内容}" value={source} onChange={e=>setSource(e.target.value)}/>
      </Field>
      <Button icon={Plus} variant="primary" onClick={add}>添加条目</Button>
      {entries.map(e=><section className="group-card stack-sm" key={e.id}>
        <div className="row apart"><b>{isDue(e,step)?'正在生效':'未生效'} · 第 {e.startingStep+e.delay} 步起</b><IconButton icon={Trash2} label="移除临时条目" onClick={()=>w.configure({ephemeral:entries.filter(i=>i.id!==e.id)})}/></div>
        <textarea rows={2} value={e.text} onChange={ev=>update(e.id,{text:ev.target.value})}/>
        <div className="field-grid">
          <Field label="延迟步数"><NumberBox label="延迟步数" min={-1e6} max={1e6} value={e.delay} onChange={delay=>update(e.id,{delay})}/></Field>
          <Field label="持续步数"><NumberBox label="持续步数" max={1e6} value={e.duration} onChange={duration=>update(e.id,{duration})}/></Field>
          <Field label="起始步数"><NumberBox label="起始步数" max={1e6} value={e.startingStep} onChange={startingStep=>update(e.id,{startingStep})}/></Field>
        </div>
        <Toggle label="循环生效" help="以正的延迟步数为周期。" value={e.repeat} onChange={repeat=>update(e.id,{repeat})}/>
        <Toggle label="反向生效" help="仅在所设时间以外生效。" value={!!e.reverse} onChange={reverse=>update(e.id,{reverse})}/>
        <Fold label="高级位置"><PlacementFields value={e.contextConfig} onChange={contextConfig=>update(e.id,{contextConfig})}/></Fold>
      </section>)}
    </div>
  </Modal>
}
export function TokenizerDialog(){
  const w=useStudio()
  const [data,setData]=useState(()=>w.text.slice(w.state.selection.from,w.state.selection.to)||w.text)
  const [mode,setMode]=useState('encode')
  const [result,setResult]=useState<Tokens>()
  const [error,setError]=useState('')
  const model=w.settings.model
  useEffect(()=>{
    let done=false
    const timer=setTimeout(()=>{
      let ids:number[]|undefined
      if(mode==='decode'){
        const raw=data.replace(/[[\]]/g,'').trim()
        ids=raw?raw.split(/[\s,，]+/).map(Number):[]
        if(ids.some(id=>!Number.isSafeInteger(id)||id<0)){setError('请输入有效的 Token ID');return}
      }
      tokenize(vocabulary(model),[mode==='decode'?'':data],true,ids).then(r=>{
        if(!done){setResult(r);setError('')}
      }).catch(e=>{if(!done)setError(errorText(e))})
    },180)
    return ()=>{done=true;clearTimeout(timer)}
  },[model,data,mode])
  const ids=result?.ids.join(', ')??''
  return <Modal title="分词器" subtitle={modelName(model)+' · 本地处理'} width="wide">
    <div className="stack">
      <Tabs items={[['encode','文本 → Token'],['decode','Token → 文本']]} className="segmented" active={mode} onChange={key=>{
        if(key!==mode){setData(key==='encode'?result?.decoded??'':ids);setMode(key)}
      }}/>
      <textarea rows={5} aria-label="待分词内容" value={data} onChange={e=>setData(e.target.value)}/>
      {error?<p className="warning-text">{error}</p>:result&&<>
        <div className="row apart"><b>{fmt(result.ids.length)} tokens</b><Button icon={Copy} onClick={()=>void navigator.clipboard.writeText(mode==='encode'?ids:result.decoded).then(()=>w.notify('已复制')).catch(w.fail)}>复制结果</Button></div>
        <div className="token-pieces">{result.pieces.map((s,i)=><span key={i} title={String(result.ids[i])}>{human(s)}</span>)}</div>
        {result.ids.length>3000&&<small>逐词着色仅显示前 3,000 个 Token，复制结果包含全部内容。</small>}
        <pre className="sample">{mode==='encode'?ids:result.decoded}</pre>
      </>}
    </div>
  </Modal>
}
