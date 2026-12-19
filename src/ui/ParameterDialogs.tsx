import { useState } from 'react'
import { Check, Copy, Download, Import, Pencil, Plus, Save, Trash2 } from 'lucide-react'
import { compatiblePersonalPreset, defaultPreset, modelName, presetsFor, protocolFor, sharesPresets } from '../core/models'
import { newBias } from '../core/story'
import type { Bias, Preset } from '../core/types'
import { downloadJson, uid } from '../core/utils'
import { exportBias, exportPreset, parseBias, parsePreset } from '../files/formats'
import { Button, chooseFiles, Field, IconButton, Modal, Select, Slider, Toggle, useStudio } from './common'
import { ListInput } from './Options'

export function BiasEditor({groups,onChange,lore=false}:{groups:Bias[];onChange:(g:Bias[])=>void;lore?:boolean}){
  const w=useStudio()
  const native=protocolFor(w.settings.model,w.endpoint.protocol)==='native'
  const patch=(id:string,part:Partial<Bias>)=>onChange(groups.map(g=>g.id===id?{...g,...part}:g))
  async function load(){
    const files=await chooseFiles('.bias,.json',true)
    if(!files.length)return
    const {readFile}=await import('../files/archive')
    const added=(await Promise.all(files.map(async file=>parseBias(JSON.parse(new TextDecoder().decode(await readFile(file))))))).flat()
    if(!added.length||added.every(g=>!g.phrases.length))throw new Error('未找到短语偏好，请检查文件格式')
    onChange([...groups,...added.map(g=>({...g,id:uid()}))])
    w.notify('已导入 '+added.length+' 组偏好')
  }
  async function save(){
    downloadJson({phraseBiasGroups:exportBias(groups,w.settings.model)},(w.story.title||'短语偏好')+'.bias')
  }
  return <div className="stack">
    <div className="row wrap">
      <Button icon={Plus} variant="primary" onClick={()=>onChange([newBias(),...groups])}>添加偏好组</Button>
      <Button icon={Import} onClick={()=>void load().catch(w.fail)}>导入</Button>
      <Button icon={Download} onClick={()=>void save().catch(w.fail)} disabled={!groups.length}>导出</Button>
    </div>
    <div className="hint">正值提高出现概率，负值降低概率。用花括号精确匹配短语，用方括号输入 Token ID 序列。可一次粘贴多行。
      {!native&&' 当前补全接口仅支持单个 Token 的偏好，一段短语只取第一个 Token。'}
    </div>
    {groups.map((g,i)=><section className="group-card stack" key={g.id}>
      <div className="row apart"><b>偏好组 {i+1}</b>
        <div className="row">
          <IconButton label="复制偏好组" icon={Copy} onClick={()=>onChange([...groups,{...structuredClone(g),id:uid()}])}/>
          <IconButton label="删除偏好组" icon={Trash2} onClick={()=>void (async()=>{
            if(!g.phrases.length||await w.ask('删除偏好组？','将移除此组的所有短语。',{danger:true,confirm:'删除'}))onChange(groups.filter(a=>a.id!==g.id))
          })()}/>
        </div>
      </div>
      <Toggle label="启用偏好" value={g.enabled} onChange={enabled=>patch(g.id,{enabled})}/>
      <Slider label="偏好强度" min={-100} max={100} step={.01} value={g.bias} onChange={bias=>patch(g.id,{bias})}/>
      <ListInput label="偏好短语" items={g.phrases} onChange={phrases=>patch(g.id,{phrases})}/>
      {native&&<>
        <Toggle label="尽量补全整个短语" value={g.ensureSequenceFinish} onChange={ensureSequenceFinish=>patch(g.id,{ensureSequenceFinish})}/>
        <Toggle label="每次生成仅生效一次" value={g.generateOnce} onChange={generateOnce=>patch(g.id,{generateOnce})}/>
      </>}
      {lore&&<Toggle label="未触发时生效" value={g.whenInactive} onChange={whenInactive=>patch(g.id,{whenInactive})}/>}
    </section>)}
  </div>
}
export function BiasDialog(){
  const w=useStudio()
  return <Modal title="短语偏好" subtitle="对整个故事生效，设定集还可单独为条目和分类指定偏好。">
    <BiasEditor groups={w.settings.bias} onChange={bias=>w.configure({bias})}/>
  </Modal>
}

export function PresetDialog(){
  const w=useStudio(),s=w.settings
  const mine=w.library.presets
  const [selected,setSelected]=useState(s.preset)
  const list=presetsFor(s.model,mine)
  const current=list.find(p=>p.id===selected)
  const custom=mine.some(p=>p.id===selected)
  const active:Preset=current??{id:'',name:'当前参数',model:s.model,parameters:s.parameters,description:''}
  const update=(p:Preset)=>w.presets(mine.map(item=>item.id===p.id?p:item))
  async function load(){
    const files=await chooseFiles('.preset,.json',true)
    if(!files.length)return
    const {readFile}=await import('../files/archive')
    const imported=await Promise.all(files.map(async file=>parsePreset(JSON.parse(new TextDecoder().decode(await readFile(file))),s.model,file.name.replace(/\.[^.]+$/,''))))
    w.presets([...mine,...imported])
    setSelected(imported.find(p=>compatiblePersonalPreset(s.model,p))?.id??selected)
    w.notify('已导入 '+imported.length+' 个预设 · '+[...new Set(imported.map(p=>modelName(p.model)))].join('、'))
  }
  async function save(){
    downloadJson(exportPreset({...active,id:active.id||uid()}),active.name+'.preset')
  }
  async function duplicate(rename=false){
    const name=await w.ask(rename?'重命名预设':'另存为预设',modelName(s.model),{label:'预设名称',initial:active.name+(rename?'':' · 副本'),confirm:'保存'})
    if(!name)return
    if(rename)update({...active,name})
    else{
      const copy={...structuredClone(active),name,id:uid()}
      w.presets([...mine,copy])
      setSelected(copy.id)
    }
  }
  async function remove(){
    if(!custom||!await w.ask('删除预设？','已使用该预设的故事将保留目前的参数。',{confirm:'删除',danger:true}))return
    w.presets(mine.filter(p=>p.id!==selected))
    if(s.preset===selected||s.basePreset===selected)w.configure({preset:'',basePreset:undefined})
    if(w.prefs.defaultPreset===selected)w.preferences({defaultPreset:''})
    if(w.prefs.lorePreset===selected)w.preferences({lorePreset:''})
    setSelected('')
  }
  const params=active.parameters
  return <Modal title="管理生成预设" subtitle={sharesPresets(s.model)?'GLM-4.6 和夏龙共用个人预设，内置预设按模型区分。':modelName(s.model)+' · 按模型保存，可导入或导出 .preset 文件'} footer={<>
    <Button icon={Import} onClick={()=>void load().catch(w.fail)}>导入</Button>
    <Button icon={Download} onClick={()=>void save().catch(w.fail)}>导出</Button>
    <span className="grow"/>
    <Button icon={Check} variant="primary" disabled={!current} onClick={()=>{
      w.configure({preset:active.id,parameters:structuredClone(params)})
      w.close()
    }}>应用预设</Button>
  </>}>
    <div className="stack">
      <div className="row">
        <Select label="要管理的预设" value={current?.id??''} options={[['','当前参数'],...list.map(p=>[p.id,(mine.some(b=>p.id===b.id)?'个人 · ':'内置 · ')+p.name] as [string,string])]} onChange={setSelected}/>
        <IconButton label="另存为预设" icon={Copy} onClick={()=>void duplicate()}/>
        {custom&&<>
          <IconButton label="重命名预设" icon={Pencil} onClick={()=>void duplicate(true)}/>
          <IconButton label="删除预设" icon={Trash2} onClick={()=>void remove()}/>
        </>}
      </div>
      {custom?<Field label="预设说明"><textarea aria-label="预设说明" rows={2} value={active.description} onChange={e=>update({...active,description:e.target.value})}/></Field>:active.description&&<p>{active.description}</p>}
      <div className="stats-grid">
        <div><small>输出长度</small><strong>{params.max_length}</strong></div>
        <div><small>随机性</small><strong>{params.temperature}</strong></div>
        <div><small>Top K</small><strong>{params.top_k}</strong></div>
        <div><small>Top P</small><strong>{params.top_p}</strong></div>
      </div>
      {custom&&<Button icon={Save} onClick={()=>void w.ask('用当前参数覆盖预设？','将更新「'+active.name+'」，其他故事中已应用的参数维持原样。',{confirm:'覆盖'}).then(ok=>{
        if(ok){update({...active,parameters:structuredClone(s.parameters)});w.configure({preset:active.id});w.notify('已更新预设')}
      })}>用当前故事参数覆盖此预设</Button>}
      <details><summary>查看全部参数</summary><pre className="sample">{JSON.stringify(params,null,2)}</pre></details>
      {!current&&<small>可将当前参数另存为个人预设。此模型初始预设为 {defaultPreset(s.model).name}。</small>}
    </div>
  </Modal>
}
