import { useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, Ban, Bookmark, BookMarked, BookOpen, Braces, ChartNoAxesColumn, ChevronDown, CircleHelp, Compass, Download, Eye, FileText, History, Layers, Maximize2, MessageSquare, NotebookPen, PanelRightClose, Pencil, Plus, RotateCcw, Save, Search, Settings2, SlidersHorizontal, Sparkles, Tag, Trash2, Waypoints, X } from 'lucide-react'
import type { BanGroup, Direction, ModelSwitchStrategy, Preset, Sampling } from '../core/types'
import { availableSamplers, defaultPreset, inputLimit, maxContext, modelName, modern, numericRanges, outputLimit, presetsFor, protocolFor, rolloverSize, samplerLabels, samplerParam, sharesPresets, type NumericParam } from '../core/models'
import { downloadJson, fmt, uid, unique } from '../core/utils'
import { Button, chooseFiles, Field, Fold, IconButton, NumberBox, Select, Slider, Tabs, Toggle, useCounts, useStudio } from './common'
import { modelNotice } from '../core/modelDirectory'
import { ModelPicker } from './ModelPicker'
import { activeBans, buildAttg } from '../core/story'
import { moduleChoices, type ModuleChoice } from '../core/modules'

export const switchStrategies:Record<ModelSwitchStrategy,{label:string;hint:string}>={
  smart:{label:'智能保留',hint:'沿用输出长度、上下文上限、系统提示和助手预填，恢复目标模型的采样参数和模块。'},
  keep:{label:'保留当前参数',hint:'同时沿用两个模型都支持的采样参数和模块，方便对比续写效果。'},
  independent:{label:'模型独立配置',hint:'每个模型分别记住长度、上下文上限、提示、预填、采样参数和模块。'},
}

export function PresetSelect({model,value,baseId,onChange,label='生成预设'}:{model:string;value:string;baseId?:string;onChange:(p:Preset)=>void;label?:string}){
  const w=useStudio()
  const options=presetsFor(model,w.library.presets)
  const id=options.some(p=>p.id===value)?value:''
  const baseName=options.find(p=>p.id===baseId)?.name??'当前配置'
  return <Select label={label} value={id} options={[...(!id?[['',baseName+'（已修改）',true] as [string,string,boolean]]:[]),...options.map(p=>[p.id,p.name] as [string,string])]}
    onChange={id=>onChange(options.find(p=>p.id===id)!)}/>
}
export function PresetBlock({edit=false}:{edit?:boolean}){
  const w=useStudio(),s=w.settings
  return <Field label="生成预设" aside={<button className="text-action" onClick={()=>edit?w.show('presets'):w.update({panel:'sampling'})}>
    {edit?'管理预设':'编辑预设'}<ArrowRight size={13}/></button>}>
    <PresetSelect model={s.model} value={s.preset} baseId={s.basePreset} onChange={p=>w.configure({preset:p.id,parameters:structuredClone(p.parameters)})}/>
  </Field>
}
function MemoryField({name,count}:{name:'memory'|'note';count?:number}){
  const w=useStudio(),s=w.settings
  const isMemory=name==='memory'
  const label=isMemory?'记忆':'作者注'
  const Icon=isMemory?Bookmark:NotebookPen
  return <div className="field memory-field">
    <div className="field-heading">
      <span title={isMemory?'Memory · 保存长期背景和情节信息':'Author’s Note · 在靠近结尾处提示模型'}><Icon size={16}/>{label}</span>
      <span className="row">
        {isMemory&&<IconButton label="生成故事摘要" size={15} icon={Sparkles} onClick={()=>w.show('inspiration',{key:'summary'})}/>}
        <IconButton label={'展开'+label} size={15} icon={Maximize2} onClick={()=>w.show('expand',{key:name})}/>
      </span>
    </div>
    <div className="writing-field">
      <textarea rows={isMemory?4:3} value={s[name]} aria-label={label} placeholder={isMemory?'填写需要 AI 记住的人物、背景和情节…':'提示叙事视角、文风或下一步情节…'}
        onChange={e=>w.configure({[name]:e.target.value})}/>
      <small>{count==null?'…':fmt(count)} tokens</small>
    </div>
  </div>
}
function QuickLore(){
  const w=useStudio()
  const entries=w.settings.lorebook.entries
  const [query,setQuery]=useState('')
  const [current,setCurrent]=useState('')
  const matches=entries.filter(e=>[e.displayName,...e.keys].join(' ').toLowerCase().includes(query.toLowerCase()))
  return <section className="quick-lore">
    <div className="field-heading">
      <span><BookMarked size={16}/>设定集 <small>{entries.length}</small></span>
      <button className="text-action" onClick={()=>w.show('lore')}>管理<ArrowRight size={14}/></button>
    </div>
    <div className="search"><Search size={15}/><input type="text" aria-label="搜索设定" placeholder="查找条目…" value={query} onChange={e=>setQuery(e.target.value)}/>
      <IconButton label="新增设定" icon={Plus} size={16} onClick={()=>w.show('lore',{key:'new'})}/></div>
    {matches.slice(0,5).map(e=><div className="quick-entry" key={e.id}>
      <div className="row">
        <button onClick={()=>setCurrent(current===e.id?'':e.id)}>{e.displayName||'未命名条目'}<ChevronDown size={13}/></button>
        <IconButton icon={Pencil} size={14} label="编辑条目" onClick={()=>w.show('lore',{key:e.id})}/>
      </div>
      {current===e.id&&!e.hidden&&<textarea rows={4} value={e.text} onChange={ev=>w.configure({lorebook:{...w.settings.lorebook,
        entries:entries.map(item=>item.id===e.id?{...item,text:ev.target.value,lastUpdatedAt:Date.now()}:item)}})}/>}
      {current===e.id&&e.hidden&&<small>这是隐藏条目，可在设定集中查看。</small>}
    </div>)}
    {query&&!matches.length&&<small>没有匹配的条目</small>}
  </section>
}
const attrs:[keyof Pick<Direction,'genre'|'tags'|'work'|'author'>,string,string][]=[
  ['genre','类型','例如，科幻、爱情'],['tags','标签','主题、人物或情节'],['author','作者','希望模仿的作者'],['work','作品标题','单独提供给模型的标题'],
]
export function ModulePicker({model,value,onChange,defaults=false}:{model:string;value:string;onChange:(v:string)=>void;defaults?:boolean}){
  const w=useStudio()
  const list=moduleChoices(model)
  const [query,setQuery]=useState('')
  const term=query.trim().toLowerCase()
  const active:ModuleChoice=list.find(([id])=>id===value)??[value,'自定义 · '+value]
  const filtered=list.filter(([id,label])=>!term||id.includes(term)||label.toLowerCase().includes(term))
  const options:ModuleChoice[]=filtered.some(([id])=>id===value)?filtered:[active,...filtered]
  const label=defaults?'默认模块':'AI 模块'
  async function select(id:string){
    if(id==='__custom'){
      const v=await w.ask('自定义模块','输入当前服务提供的原生 prefix 值，不需要上传模块文件。',{label:'模块 ID',confirm:'使用'})
      if(!v)return
      if(!/^[a-zA-Z0-9_.:/-]+$/.test(v)){w.notify('模块 ID 含不支持的字符',true);return}
      id=v
    }
    setQuery('')
    onChange(id)
  }
  return <Field label={label}>
    {list.length>10&&<input type="search" aria-label="查找模块" value={query} onChange={e=>setQuery(e.target.value)} placeholder={'查找 '+list.length+' 个内置模块…'}/>}
    <Select label={label} value={value} options={[...options,['__custom','自定义模块 ID…']]} onChange={v=>void select(v)}/>
    {term&&!filtered.length&&<small>未找到匹配模块，保留当前选择。</small>}
    {list.length===1&&<small>当前模型没有内置模块。仅在服务支持时填写自定义 ID。</small>}
  </Field>
}
function StoryPanel(){
  const w=useStudio(),s=w.settings
  const {counts}=useCounts([s.memory,s.note],s.model)
  const adventure=s.mode==='adventure'
  const notice=modelNotice(w.endpoint,s.model)
  const strategy=switchStrategies[w.prefs.modelSwitchStrategy]
  return <div className="panel-content">
    <section className="story-mode">
      <span className="mode-icon">{adventure?<Compass size={21}/>:<BookOpen size={21}/>}</span>
      <div><small>故事模式</small>
        <Select label="故事模式" options={[['story','小说创作'],['adventure','文字冒险']]} value={s.mode}
          onChange={mode=>w.configure({mode:mode as Direction['mode']})}/>
      </div>
    </section>
    <section className="panel-section">
      <Field label="AI 模型" aside={<div className="row model-actions">
        <button className="text-action" title={strategy.hint} aria-label={'模型切换策略 · '+strategy.label} onClick={()=>w.show('settings',{key:'ai'})}>{strategy.label}</button>
        <button className="text-action" onClick={()=>w.show('settings',{key:'defaults'})}>默认设置<Settings2 size={13}/></button>
      </div>}>
        <ModelPicker value={s.model} onChange={id=>w.changeModel(id)}/>
        {notice&&<small className="warning-text">{notice}</small>}
      </Field>
      {!modern(s.model)&&(adventure?<small>文字冒险模式会自动使用文字冒险模块。</small>:
        <ModulePicker key={s.model} model={s.model} value={s.prefix} onChange={prefix=>w.configure({prefix})}/>)}
      <PresetBlock/>
    </section>
    <section className="panel-section memory-group">
      <MemoryField name="memory" count={counts[0]}/>
      <MemoryField name="note" count={counts[1]}/>
    </section>
    <Fold icon={Tag} label="类型与标签" count={[s.genre,s.tags,s.author,s.work].filter(Boolean).length||undefined}>
      {attrs.map(([name,label,hint])=><Field key={name} label={label}><input value={s[name]} placeholder={hint} aria-label={label} onChange={e=>w.configure({[name]:e.target.value})}/></Field>)}
      <small className="wrap">{buildAttg(s)||'按 ATTG 格式附在记忆前，留空即可省略。'}</small>
    </Fold>
    <section className="panel-section"><QuickLore/></section>
    <section className="panel-section">
      <div className="minor-heading">故事选项</div>
      <Button icon={ChartNoAxesColumn} onClick={()=>w.show('stats')}>查看统计</Button>
      <Button icon={Download} onClick={()=>w.show('export')}>导出故事</Button>
      <Button icon={FileText} onClick={()=>void w.duplicate(w.story.id,true).catch(w.fail)}>复制为新开篇</Button>
      <Button icon={Trash2} variant="ghost" className="danger-text" onClick={()=>void w.trash(w.story.id).catch(w.fail)}>移到回收站</Button>
    </section>
  </div>
}
export function ListInput({label,items,onChange,hint}:{label:string;items:string[];onChange:(v:string[])=>void;hint?:string}){
  const [draft,setDraft]=useState('')
  const add=()=>{
    if(!draft.trim())return
    onChange(unique([...items,...draft.split('\n').map(s=>s.trim())]))
    setDraft('')
  }
  return <div className="stack-sm">
    <div className="row">
      <input value={draft} aria-label={label} placeholder={hint??'输入后按回车添加'} onChange={e=>setDraft(e.target.value)}
        onBlur={add}
        onPaste={e=>{
          const lines=e.clipboardData.getData('text/plain')
          if(!lines.includes('\n')||draft)return
          e.preventDefault()
          onChange(unique([...items,...lines.split('\n').map(s=>s.trim())]))
        }}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();add()}}}/>
      <IconButton label={'添加'+label} icon={Plus} onClick={add} disabled={!draft.trim()}/>
    </div>
    <div className="chips">{items.map((value,i)=><button key={i} onClick={()=>onChange(items.filter((_,n)=>n!==i))} title={'移除 '+value}>{value}<X size={13}/></button>)}</div>
  </div>
}
function BannedTokens(){
  const w=useStudio(),s=w.settings
  const groups=s.banGroups??[]
  const patch=(group:BanGroup,part:Partial<BanGroup>)=>w.configure({banGroups:groups.map(g=>g===group?{...g,...part}:g)})
  async function load(){
    const files=await chooseFiles('.badwords,.json',true)
    if(!files.length)return
    const {parseBadWords}=await import('../files/formats')
    const {readFile}=await import('../files/archive')
    const incoming=(await Promise.all(files.map(async file=>parseBadWords(JSON.parse(new TextDecoder().decode(await readFile(file)))))))
      .flat().filter(g=>g.phrases.length).map(g=>({...g,id:uid()}))
    if(!incoming.length)throw new Error('没有可导入的禁用词')
    if(w.settings!==s)throw new Error('故事设置已改变，请重新选择文件')
    w.configure({banGroups:[...groups,...incoming]})
    w.notify('已追加 '+incoming.length+' 组禁用词')
  }
  async function save(){
    const {exportBadWords}=await import('../files/formats')
    downloadJson(exportBadWords(s),(w.story.title||'禁用词')+'.badwords')
  }
  async function remove(group:BanGroup){
    if(group.phrases.length&&!await w.ask('删除禁用词组？','将移除此组中的 '+group.phrases.length+' 个词。',{confirm:'删除',danger:true}))return
    w.configure({banGroups:groups.filter(g=>g!==group)})
  }
  return <Fold label="禁用词与 Token" icon={Ban} count={activeBans(s).length}>
    <div className="row wrap">
      <Button className="grow" onClick={()=>void load().catch(w.fail)}>导入词表</Button>
      <Button className="grow" onClick={()=>void save().catch(w.fail)} disabled={!s.ban.length&&!groups.some(g=>g.phrases.length)}>导出词表</Button>
    </div>
    <small>{protocolFor(s.model,w.endpoint.protocol)==='completions'?'补全接口只禁用单个 Token。多 Token 词条会保留，当前请求暂时跳过。':'可用 {精确短语} 或 [12, 34] 指定 Token 序列。'}</small>
    <Toggle label="启用默认词组" value={s.banEnabled!==false} onChange={banEnabled=>w.configure({banEnabled})}/>
    <ListInput label="禁用词" items={s.ban} onChange={ban=>w.configure({ban})}/>
    {groups.map((g,i)=><div key={g.id} className="stack-sm group-card">
      <div className="row apart"><Toggle label={'启用词组 '+(i+1)} value={g.enabled} onChange={enabled=>patch(g,{enabled})}/>
        <IconButton label={'删除词组 '+(i+1)} icon={Trash2} onClick={()=>void remove(g)}/></div>
      <ListInput label={'词组 '+(i+1)+' 禁用词'} items={g.phrases} onChange={phrases=>patch(g,{phrases})}/>
    </div>)}
    <Button icon={Plus} onClick={()=>w.configure({banGroups:[...groups,{id:uid(),enabled:true,phrases:[]}]})}>添加禁用词组</Button>
    {!modern(s.model)&&<Toggle label="禁用方括号" value={s.banBrackets} onChange={banBrackets=>w.configure({banBrackets})}/>}
  </Fold>
}
function AdvancedPanel(){
  const w=useStudio(),s=w.settings
  const limit=inputLimit(s,w.endpoint)
  return <div className="panel-content">
    <section className="panel-section">
      <div className="field-heading"><span><Layers size={16}/>上下文</span><small>{fmt(limit)} tokens</small></div>
      <Button icon={Eye} onClick={()=>w.show('context')}>查看当前上下文</Button>
      <Button icon={History} disabled={!w.state.last} onClick={()=>w.show('context',{key:'previous'})}>查看上次请求</Button>
      <Button icon={Settings2} onClick={()=>w.show('placements')}>上下文位置与预算</Button>
      <Button icon={Waypoints} onClick={()=>w.show('ephemeral')}>临时上下文 · {s.ephemeral.length}</Button>
      <Field label="上下文上限" help={s.contextSize>limit?'已记住 '+fmt(s.contextSize)+'，当前最多使用 '+fmt(limit)+' 个 Token。切回支持的模型时自动恢复。':
        rolloverSize(s,w.endpoint)?'当前从 28,672 起算，最多额外使用 8,192 个 Token。填非零值后按固定上限处理。':'包含输出长度。填 0 时按模型和订阅自动设置。'}>
        <NumberBox label="上下文上限" value={Math.min(s.contextSize,limit)} min={0} max={maxContext(s.model)} onChange={contextSize=>w.configure({contextSize})}/>
      </Field>
      <Toggle label="开篇标记" help="在上下文开头添加 ⁂，提示故事开始。" value={s.preamble} onChange={preamble=>w.configure({preamble})}/>
    </section>
    {modern(s.model)&&<Fold label="系统提示与预填" icon={Braces} defaultOpen>
      <small>{w.prefs.modelSwitchStrategy==='independent'?'当前故事按模型分别保存系统提示和助手预填。':'切换模型时沿用以下内容。模型不支持时会保留内容，暂时不发送。'}</small>
      {(['system','prefill'] as const).map((k,i)=><Field key={k} label={i?'助手预填':'系统提示'} aside={<IconButton icon={Maximize2} size={15} label={i?'展开预填':'展开系统提示'} onClick={()=>w.show('expand',{key:k})}/>}>
        <textarea rows={i?2:4} aria-label={i?'助手预填':'系统提示'} placeholder={i?'在最近一条助手消息开头插入…':'留空使用默认提示，单个空格禁用默认值。'} value={s[k]} onChange={e=>w.configure({[k]:e.target.value})}/>
      </Field>)}
    </Fold>}
    <section className="panel-section">
      <div className="field-heading"><span>短语偏好</span><small>{s.bias.length} 组</small></div>
      <Button icon={SlidersHorizontal} onClick={()=>w.show('bias')}>管理短语偏好</Button>
      <Toggle label="减少故事分隔符" help="对 *** 和 ⁂ 使用 −0.12 的默认偏好。" value={s.defaultBias} onChange={defaultBias=>w.configure({defaultBias})}/>
      {modern(s.model)&&<small>补全接口会对短语的第一个 Token 应用偏好。</small>}
    </section>
    <BannedTokens/>
    <Fold label="停止序列" icon={MessageSquare} count={s.stop.length}>
      <ListInput label="停止序列" items={s.stop} onChange={stop=>w.configure({stop})}/>
      {s.stop.length>0&&<button className="text-action" onClick={()=>w.configure({disabledStops:unique([...(s.disabledStops??[]),...s.stop]),stop:[]})}>暂时停用全部</button>}
      {!!s.disabledStops?.length&&<div className="stack-sm"><small>已停用 · 点击重新启用</small>
        <div className="chips">{s.disabledStops.map(t=><button key={t} onClick={()=>w.configure({stop:unique([...s.stop,t]),disabledStops:s.disabledStops?.filter(v=>v!==t)})}>{t}<Plus size={13}/></button>)}</div>
      </div>}
      <small>生成遇到序列时停止，换行可输入 \n。</small>
    </Fold>
    <section className="panel-section">
      <Toggle label="返回 Token 概率" value={w.prefs.logprobs>0} onChange={v=>w.preferences({logprobs:v?5:0})}/>
      {w.prefs.logprobs>0&&<Toggle label="在正文中显示候选词" value={w.prefs.inlineProbabilities} onChange={v=>w.preferences({inlineProbabilities:v})}/>}
      <Button icon={Eye} onClick={()=>w.show('probabilities')}>查看候选词</Button>
      <Button icon={Braces} onClick={()=>w.show('tokenizer')}>分词器</Button>
      <Button icon={FileText} disabled={w.busy} onClick={()=>w.show('scripts')}>用户脚本{w.enabledScripts.length?' · '+w.enabledScripts.length+' 个运行中':''}</Button>
    </section>
  </div>
}
const labels:Record<NumericParam,string>={
  max_length:'输出长度',min_length:'最小长度',temperature:'随机性',top_k:'Top K',top_p:'Top P',top_a:'Top A',min_p:'Min P',
  typical_p:'Typical P',tail_free_sampling:'Tail Free',repetition_penalty:'重复惩罚',repetition_penalty_range:'惩罚范围',repetition_penalty_slope:'惩罚斜率',
  repetition_penalty_frequency:'频率惩罚',repetition_penalty_presence:'存在惩罚',cfg_scale:'引导强度',mirostat_tau:'Mirostat Tau',
  mirostat_lr:'Mirostat 学习率',math1_temp:'统一线性',math1_quad:'统一二次',math1_quad_entropy_scale:'熵缩放',math2_cubic:'统一三次',
}
function SamplingPanel(){
  const w=useStudio(),s=w.settings,p=s.parameters
  const editor=(patch:Partial<Sampling>)=>{
    const parameters={...p,...patch}
    if(parameters.min_length>parameters.max_length)parameters.min_length=parameters.max_length
    w.configure({parameters,preset:'',basePreset:s.preset||s.basePreset})
  }
  const modernModel=modern(s.model),allowed=availableSamplers(s.model)
  const limit=outputLimit(s.model,w.endpoint)
  const order=p.order.filter(o=>allowed.includes(o.id))
  const updateOrder=(items:Sampling['order'])=>editor({order:[...items,...p.order.filter(o=>!allowed.includes(o.id))]})
  function move(i:number,by:number){
    const list=order.slice()
    list.splice(i+by,0,...list.splice(i,1))
    updateOrder(list)
  }
  const slider=(key:NumericParam)=>{
    const [min,maximum,step]=numericRanges[key]
    const max=key==='min_length'?Math.min(p.max_length,limit):key==='max_length'?limit:maximum
    return <Slider key={key} label={labels[key]} min={min} max={max} step={step} value={Math.min(p[key],max)} onChange={v=>editor({[key]:v})}/>
  }
  async function save(){
    const hint=sharesPresets(s.model)?'预设保存在当前浏览器，GLM-4.6 和夏龙可共用。':'此配置将保存在当前浏览器，可在同模型的其他故事中使用。'
    const name=await w.ask('保存为预设',hint,{label:'预设名称',initial:'我的 '+modelName(s.model),confirm:'保存'})
    if(!name)return
    const id=uid()
    w.presets([...w.library.presets,{id,name,model:s.model,parameters:structuredClone(p),description:''}])
    w.configure({preset:id})
    w.notify('已保存预设')
  }
  return <div className="panel-content">
    <section className="panel-section">
      <PresetBlock edit/>
      <div className="row">
        <Button className="grow" icon={Save} onClick={()=>void save()}>另存预设</Button>
        <Button variant="ghost" icon={RotateCcw} onClick={()=>{
          const base=defaultPreset(s.model,s.preset||s.basePreset,w.library.presets)
          w.configure({preset:base.id,parameters:structuredClone(base.parameters)})
        }}>重置</Button>
      </div>
    </section>
    <section className="panel-section">
      <div className="field-heading"><span>生成选项</span><small>Token</small></div>
      {slider('max_length')}{!modernModel&&slider('min_length')}
      {p.max_length>limit&&<small>已记住 {fmt(p.max_length)}，当前接口最多输出 {fmt(limit)} 个 Token。切回支持的接口时自动恢复。</small>}
      <Toggle label="流式续写" value={w.prefs.stream} onChange={stream=>w.preferences({stream})}/>
      <Toggle label="在句末结束" value={w.prefs.sentenceEnd} onChange={sentenceEnd=>w.preferences({sentenceEnd})}/>
    </section>
    <section className="panel-section">
      <div className="field-heading"><span>采样设置</span><span title={modernModel?'补全服务自行决定采样顺序':'从上到下依次执行已开启的采样器'}><CircleHelp size={15}/></span></div>
      {order.map((slot,i)=><div key={slot.id} className="sampler">
        <div className="row">
          <Toggle label={samplerLabels[slot.id]} value={slot.enabled} onChange={enabled=>updateOrder(order.map(item=>item.id===slot.id?{...item,enabled}:item))}/>
          {!modernModel&&<>
            <IconButton label={'上移'+samplerLabels[slot.id]} icon={ArrowUp} size={14} disabled={i===0} onClick={()=>move(i,-1)}/>
            <IconButton label={'下移'+samplerLabels[slot.id]} icon={ArrowDown} size={14} disabled={i===order.length-1} onClick={()=>move(i,1)}/>
          </>}
        </div>
        {slot.enabled&&<div className="sampler-body">
          {samplerParam[slot.id].map(slider)}
          {slot.id==='cfg'&&<textarea rows={3} value={p.cfg_uc} placeholder="负面提示" onChange={e=>editor({cfg_uc:e.target.value})}/>}
        </div>}
      </div>)}
    </section>
    <Fold label="重复惩罚" icon={RotateCcw} defaultOpen>
      {!modernModel&&<>{slider('repetition_penalty')}
        <Toggle label="动态惩罚范围" help="使用上下文中实际保留的正文 Token 数作为范围。" value={s.dynamicPenaltyRange} onChange={dynamicPenaltyRange=>w.configure({dynamicPenaltyRange})}/>
        {!s.dynamicPenaltyRange&&slider('repetition_penalty_range')}{slider('repetition_penalty_slope')}</>}
      {slider('repetition_penalty_frequency')}{slider('repetition_penalty_presence')}
      {!modernModel&&<>
        <Toggle label="常用标点白名单" value={p.repetition_penalty_default_whitelist} onChange={v=>editor({repetition_penalty_default_whitelist:v})}/>
        <Field label="重复短语惩罚"><Select label="重复短语惩罚" value={p.phrase_rep_pen} options={[['off','关闭'],['very_light','很轻'],['light','轻'],['medium','适中'],['aggressive','强'],['very_aggressive','很强']]} onChange={v=>editor({phrase_rep_pen:v as Sampling['phrase_rep_pen']})}/></Field>
      </>}
    </Fold>
  </div>
}
export function Options({collapse}:{collapse:()=>void}){
  const w=useStudio()
  const panel=w.state.panel
  return <>
    <div className="options-bar bar">
      <IconButton label="收起故事设置" icon={PanelRightClose} onClick={collapse}/>
      <Tabs active={panel} items={[['story','故事'],['advanced','高级'],['sampling','参数',SlidersHorizontal]]} onChange={id=>w.update({panel:id as typeof panel})}/>
    </div>
    <div className="options-scroll scroll" key={panel+w.story.id}>
      {panel==='story'?<StoryPanel/>:panel==='advanced'?<AdvancedPanel/>:<SamplingPanel/>}
    </div>
  </>
}
