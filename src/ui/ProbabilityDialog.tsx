import { useState } from 'react'
import { ArrowRight, Check, Copy, Sparkles } from 'lucide-react'
import { length, probabilityRanges, replace, run } from '../core/manuscript'
import { clamp, human } from '../core/utils'
import { Button, IconButton, Modal, Slider, Toggle, useStudio } from './common'

const percent=(v:number)=>(v*100).toFixed(v>=.01?1:3)+'%'
const label=(text:string)=>human(text).replace(/ /g,'␣')||'∅'
export function ProbabilityDialog({initial}:{initial?:string}){
  const w=useStudio()
  const {last}=w.state
  const probabilities=last?.probabilities??[]
  const [index,setIndex]=useState(clamp(Number(initial)||0,0,Math.max(0,probabilities.length-1)))
  const [truncate,setTruncate]=useState(false)
  const current=probabilities[index]
  const range=probabilityRanges(w.doc,last).get(index)
  const change=w.doc.nodes[w.doc.current].changes[0]
  const end=change&&change.at+length(change.after)
  const [alternate,setAlternate]=useState('')
  const prefs=w.prefs
  function apply(){
    if(!range||!alternate||w.busy)return
    const to=truncate?end:range.to
    const doc=replace(w.doc,{from:range.from,to},run(alternate,'ai'),{kind:'alternative',label:'替换候选词',model:String(last?.plan.body.model)})
    w.setDoc(doc)
    w.closeAll()
    requestAnimationFrame(()=>w.editor?.select(range.from+alternate.length))
  }
  const source=current?.alternatives.filter(a=>a.text&&a.text!==current.text).sort((a,b)=>b.probability-a.probability)??[]
  return <Modal title="Token 概率" width={current?'wide':'medium'} subtitle="查看最近一次请求的模型候选词。空格显示为 ␣，换行显示为 \n。"
    footer={current&&<>
      {alternate&&<div className="row grow"><code className="ellipsis">{label(current.text)}</code><ArrowRight size={15}/><code className="ellipsis">{label(alternate)}</code></div>}
      <Button disabled={!range||!alternate||w.busy} variant="primary" icon={Check} onClick={apply}>应用候选词</Button>
    </>}>
    <div className="stack">
      <Toggle label="返回 Token 概率" value={prefs.logprobs>0} onChange={on=>w.preferences({logprobs:on?5:0})}/>
      {!!prefs.logprobs&&<>
        <Toggle label="在正文中显示候选词" value={prefs.inlineProbabilities} onChange={inlineProbabilities=>w.preferences({inlineProbabilities})}/>
        <Slider label="候选词数量" min={1} max={30} value={prefs.logprobs} onChange={logprobs=>w.preferences({logprobs})}/>
      </>}
      {!current?<div className="empty"><Sparkles size={25}/>
        <p>{!prefs.logprobs?'开启后，从下一次生成开始记录候选词。':'暂无概率数据，请在开启后生成一段文字。部分服务不会返回候选词。'}</p>
      </div>:<>
        <div className="token-strip">
          {probabilities.map((p,i)=><button key={i} aria-pressed={index===i} title={percent(p.probability)}
            style={{backgroundColor:'color-mix(in srgb, var('+(p.probability>.65?'--green':p.probability>.2?'--accent':'--danger')+') 18%, transparent)'}}
            onClick={()=>{setIndex(i);setAlternate('')}}>{label(p.text)}</button>)}
        </div>
        <div className="row wrap"><small>{index+1} / {probabilities.length}</small><code className="wrap grow">{label(current.text)}</code><b>{percent(current.probability)}</b>
          <IconButton icon={Copy} label="复制 Token" onClick={()=>void navigator.clipboard.writeText(current.text).then(()=>w.notify('已复制')).catch(w.fail)}/></div>
        {!range&&<div className="info-box">这个 Token 无法与当前正文精确对应。仍可以查看和复制候选词。</div>}
        <div className="stack-sm probability-list scroll">
          {!source.length&&<small>服务未返回其他候选词</small>}
          {source.map((item,i)=><div className="row" key={i}>
            <button className="probability-choice grow" disabled={!range||item.text.includes('\uFFFD')} aria-pressed={item.text===alternate} onClick={()=>setAlternate(item.text)}>
              <code className="ellipsis">{label(item.text)}</code>
              <span><i style={{width:percent(item.probability)}}/></span>
              <small>{percent(item.probability)}</small>
            </button>
            <IconButton icon={Copy} label="复制候选词" onClick={()=>void navigator.clipboard.writeText(item.text).then(()=>w.notify('已复制')).catch(w.fail)}/>
          </div>)}
        </div>
        {range&&range.to<end&&<Toggle label="截去此词之后的生成内容" help="只影响本次生成的文字。原本就存在的下文会保留，可撤销。" value={truncate} onChange={setTruncate}/>}
      </>}
    </div>
  </Modal>
}
