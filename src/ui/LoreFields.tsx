import { useState } from 'react'
import { Check, Eye, EyeOff, Plus, Sparkles, Square } from 'lucide-react'
import type { Category, LoreEntry } from '../core/types'
import { Conditions } from './Conditions'
import { modelName } from '../core/models'
import { placement } from '../core/story'
import { fmt, unique } from '../core/utils'
import { Button, Field, Fold, IconButton, NumberBox, Select, Tabs, Toggle, useCounts, useStudio } from './common'
import { BiasEditor } from './ParameterDialogs'
import { PlacementFields } from './ContextDialogs'
import { ListInput } from './Options'

type UpdateEntry=(part:Partial<LoreEntry>)=>void

function Generator({entry:e,patch}:{entry:LoreEntry;patch:UpdateEntry}){
  const w=useStudio()
  const [type,setType]=useState('角色')
  const [hint,setHint]=useState('')
  const [result,setResult]=useState('')
  const running=w.state.running?.action.kind==='lore'
  async function generate(){
    const desc=[type,e.displayName,e.keys.join('、'),hint].filter(Boolean).join('，')
    const example='示例要求「地点，落潮湾」。示例条目「落潮湾是群岛最西端的小港。每天退潮后，港口的石阶会露出一排旧船名。」\n本条要求「'+desc+'」'
    const output=await w.perform({kind:'lore',instruction:w.prefs.legacyLore?example:desc,selection:e.text},w.doc,true)
    if(output)setResult(output.trim())
  }
  return <div className="stack">
    <div className="row">
      <Select label="设定类型" options={['角色','地点','物品','组织','种族','概念','事件','自由设定'].map(s=>[s,s])} value={type} onChange={setType}/>
      <small>{modelName(w.prefs.loreModel||w.settings.model)}</small>
    </div>
    <textarea aria-label="设定生成要求" rows={2} placeholder="例如，描写她的外貌、性格和隐秘的动机" value={hint} onChange={ev=>setHint(ev.target.value)}/>
    {running?<Button icon={Square} onClick={()=>w.stop()}>停止生成</Button>:
      <Button icon={Sparkles} disabled={w.busy} onClick={()=>void generate()}>{result?'重新生成':'生成条目内容'}</Button>}
    {(running||result)&&<>
      <textarea aria-label="生成的条目" rows={5} value={running?w.state.running?.partial:result} disabled={running} onChange={ev=>setResult(ev.target.value)}/>
      <div className="row wrap">
        <Button disabled={!result||running} icon={Check} variant="primary" onClick={()=>{patch({text:result});setResult('')}}>采用内容</Button>
        {e.text&&<Button disabled={!result||running} icon={Plus} onClick={()=>{patch({text:e.text+'\n'+result});setResult('')}}>追加</Button>}
      </div>
    </>}
  </div>
}

export function EntryFields({entry:e,patch,fresh}:{entry:LoreEntry;patch:UpdateEntry;fresh:boolean}){
  const w=useStudio()
  const [tab,setTab]=useState('content')
  const [revealed,reveal]=useState(false)
  const {counts}=useCounts([e.text],w.settings.model)
  const visible=!e.hidden||revealed
  return <div className="stack">
    <div className="field-grid">
      <Field label="条目名称">
        <input data-initial={fresh?'':undefined} aria-label="条目名称" value={e.displayName} placeholder="未命名条目" onChange={ev=>patch({displayName:ev.target.value})}/>
      </Field>
      <Field label="所属分类">
        <Select label="所属分类" value={e.category} options={[['','未分类'],...w.settings.lorebook.categories.map(c=>[c.id,c.name||'未命名分类'] as [string,string])]} onChange={category=>patch({category})}/>
      </Field>
    </div>
    <Tabs className="segmented" active={tab} items={[['content','内容'],['rules','触发'],['position','位置'],['bias','偏好']]} onChange={setTab}/>
    {tab==='content'&&<>
      <div className="field-grid">
        <Toggle label="启用条目" value={e.enabled} onChange={enabled=>patch({enabled})}/>
        <Toggle label="始终启用" value={e.forceActivation} onChange={forceActivation=>patch({forceActivation})}/>
      </div>
      <Field label="条目内容" aside={<div className="row"><small>{counts.length?fmt(counts[0]):'…'} tokens</small>
        {e.hidden&&<IconButton icon={revealed?EyeOff:Eye} label={revealed?'隐藏内容':'显示内容'} onClick={()=>reveal(!revealed)}/>}</div>}>
        {visible?<textarea aria-label="条目内容" rows={6} value={e.text} placeholder="写下人物、场景或世界观的关键信息…" onChange={ev=>patch({text:ev.target.value})}/>:
          <Button icon={Eye} onClick={()=>reveal(true)}>查看隐藏内容</Button>}
      </Field>
      <Field label="触发词" aside={e.displayName?<button className="text-action" onClick={()=>patch({keys:unique([...e.keys,e.displayName.trim()])})}>添加名称</button>:null}
        help="直接输入关键词，使用 & 组合多个词，或填写 /正则表达式/i。每行一个，可批量粘贴。">
        <ListInput label="触发词" items={e.keys} onChange={keys=>patch({keys})}/>
      </Field>
      {!e.forceActivation&&!e.keys.length&&!e.conditions.length&&<div className="hint warning-text">请填写触发词、设置条件或开启「始终启用」，让模型读取该条目。</div>}
      {visible&&<Fold label="AI 生成设定" icon={Sparkles}><Generator entry={e} patch={patch}/></Fold>}
      <Fold label="个人备注与隐藏">
        <textarea aria-label="个人备注" rows={3} value={e.notes} placeholder="仅用于整理，不加入上下文" onChange={ev=>patch({notes:ev.target.value})}/>
        <Toggle label="隐藏内容" value={e.hidden} help="默认收起条目内容。仍会发送给模型，导出文件也保留原文。" onChange={hidden=>{reveal(false);patch({hidden})}}/>
      </Fold>
    </>}
    {tab==='rules'&&<>
      <Field label="回看范围（字符）" help="在故事末尾检查触发词，0 表示不检查正文。">
        <NumberBox label="回看范围" max={10000} step={1} value={e.searchRange} onChange={searchRange=>patch({searchRange})}/>
      </Field>
      <Toggle label="匹配所有触发词" value={e.matchAll} onChange={matchAll=>patch({matchAll})}/>
      <Toggle label="允许级联触发" help="也检查记忆、作者注和其他已触发条目的内容。" value={e.nonStoryActivatable} onChange={nonStoryActivatable=>patch({nonStoryActivatable})}/>
      <Toggle label="相对最近一次匹配插入" value={e.keyRelative} onChange={keyRelative=>patch({keyRelative})}/>
      <hr/><b>附加条件</b>
      <Conditions entry={e} patch={patch}/>
    </>}
    {tab==='position'&&<>
      {w.settings.lorebook.categories.some(c=>c.id===e.category&&c.subcontext)&&<small>当前分类会先合并已触发条目，再使用分类的位置与预算。</small>}
      <PlacementFields value={e.contextConfig} onChange={contextConfig=>patch({contextConfig})}/>
    </>}
    {tab==='bias'&&<BiasEditor lore groups={e.loreBiasGroups} onChange={loreBiasGroups=>patch({loreBiasGroups})}/>}
  </div>
}

export function CategoryFields({item:c,patch}:{item:Category;patch:(part:Partial<Category>)=>void}){
  const w=useStudio(),book=w.settings.lorebook
  const count=book.entries.filter(e=>e.category===c.id).length
  async function applyAll(){
    if(!await w.ask('更新分类的插入设置？','将覆盖「'+c.name+'」中 '+count+' 个条目的位置、预算与裁剪设置。文字和触发条件保持原样。',{confirm:'应用到现有条目'}))return
    w.configure({lorebook:{...book,entries:book.entries.map(e=>e.category!==c.id?e:{...e,contextConfig:{...c.defaultPlacement},lastUpdatedAt:Date.now()})}})
    w.notify('已应用到 '+count+' 个条目')
  }
  return <div className="stack">
    <Field label="分类名称"><input aria-label="分类名称" value={c.name} onChange={ev=>patch({name:ev.target.value})}/></Field>
    <Toggle label="启用分类" help="关闭后，该分类中的所有条目和短语偏好都会停用。" value={c.enabled} onChange={enabled=>patch({enabled})}/>
    <Field label="条目标题" help="为该分类的每个条目添加开头文字。"><input aria-label="条目标题" value={c.header} onChange={ev=>patch({header:ev.target.value})}/></Field>
    <Fold label="分类默认位置与预算">
      <Toggle label="新条目继承分类设置" help="从分类内新建时采用以下设置。移入的条目保留自己的位置。" value={!!c.useCategoryDefaults} onChange={useCategoryDefaults=>patch({useCategoryDefaults})}/>
      <PlacementFields value={c.defaultPlacement??placement()} onChange={defaultPlacement=>patch({defaultPlacement})}/>
      <Button disabled={!count} onClick={()=>void applyAll()}>应用到现有条目 · {count}</Button>
    </Fold>
    <Toggle label="创建子上下文" help="合并所有触发的条目，共用插入位置和 Token 预算。" value={c.subcontext} onChange={subcontext=>patch({subcontext})}/>
    {c.subcontext&&<PlacementFields value={c.contextConfig} onChange={contextConfig=>patch({contextConfig})}/>}
    <Fold label="分类短语偏好" count={c.bias.length}><BiasEditor lore groups={c.bias} onChange={bias=>patch({bias})}/></Fold>
  </div>
}
