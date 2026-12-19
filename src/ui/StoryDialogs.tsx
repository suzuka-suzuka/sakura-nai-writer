import { useMemo, useState } from 'react'
import { ArrowRight, BookOpen, Check, Compass, Copy, FolderPlus, Heart, ImagePlus, Import, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { Layer } from '../studio'
import { coverUrl, covers, examples } from '../core/examples'
import { createStory, duplicateStory, replacePlaceholders } from '../core/story'
import { plain } from '../core/manuscript'
import type { Shelf } from '../core/types'
import { uid } from '../core/utils'
import { Button, chooseFiles, chooseStories, Field, IconButton, Modal, Select, Toggle, useStudio } from './common'
import { shelfPath } from './Library'
import { ModelPicker } from './ModelPicker'
import type { Imported } from '../files/formats'

export function Confirm({prompt}:{prompt:NonNullable<Layer['prompt']>}){
  const w=useStudio()
  const [value,setValue]=useState(prompt.initial??'')
  function submit(){
    if(prompt.label&&!value.trim())return
    prompt.resolve(prompt.label?value.trim():'yes')
    w.close()
  }
  return <Modal title={prompt.title} width="small" footer={<>
    <Button variant="ghost" onClick={()=>w.close()}>取消</Button>
    <Button variant={prompt.danger?'danger':'primary'} disabled={!!prompt.label&&!value.trim()} onClick={submit}>{prompt.confirm??'确认'}</Button>
  </>}>
    <div className="stack">
      <p className="wrap">{prompt.message}</p>
      {prompt.label&&<Field label={prompt.label}><input data-initial aria-label={prompt.label} maxLength={140} value={value} onChange={e=>setValue(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)submit()}}/></Field>}
    </div>
  </Modal>
}
export function NewStory({shelf}:{shelf?:string}){
  const w=useStudio()
  const [mode,setMode]=useState<'story'|'adventure'>('story')
  const [name,setName]=useState('')
  const [model,setModel]=useState(w.prefs.model)
  const prefs=useMemo(()=>model===w.prefs.model?w.prefs:{...w.prefs,model,defaultModule:'vanilla'},[model,w.prefs])
  const templates=useMemo(()=>examples(prefs,w.library.presets),[prefs,w.library.presets])
  const [working,setWorking]=useState(false)
  async function create(index?:number){
    if(w.busy||working)return
    setWorking(true)
    try{
      const story=index==null?createStory(name.trim()||'未命名故事','',prefs,w.library.presets):
        duplicateStory(templates[index],name.trim()||templates[index].title)
      story.shelf=shelf??''
      if(index==null)story.settings.mode=mode
      await w.add([story])
      requestAnimationFrame(()=>w.editor?.focus())
    }finally{setWorking(false)}
  }
  return <Modal title="新建故事" className="new-dialog" footer={<>
    <Button variant="ghost" icon={Import} onClick={()=>chooseStories(w)}>导入文件</Button>
    <span className="grow"/>
    <Button variant="primary" icon={Plus} busy={working} disabled={w.busy} onClick={()=>void create().catch(w.fail)}>开始创作</Button>
  </>}>
    <div className="stack">
      <div className="mode-choices">
        <button aria-pressed={mode==='story'} onClick={()=>setMode('story')}><BookOpen/><b>小说创作</b><small>直接编辑，和 AI 交替写作</small></button>
        <button aria-pressed={mode==='adventure'} onClick={()=>setMode('adventure')}><Compass/><b>文字冒险</b><small>用行动和对话推动情节</small></button>
      </div>
      <Field label="故事标题">
        <input data-initial placeholder="未命名故事" value={name} aria-label="新故事标题" onChange={e=>setName(e.target.value)} onKeyDown={e=>{
          if(e.key==='Enter'&&!e.nativeEvent.isComposing)void create().catch(w.fail)
        }}/>
      </Field>
      <Field label="AI 模型"><ModelPicker label="新故事模型" value={model} onChange={setModel}/></Field>
      <hr/>
      <div className="row apart"><h4>或从示例开篇开始</h4><small>使用独立副本</small></div>
      <div className="templates">
        {templates.map((s,i)=><button key={s.id} onClick={()=>void create(i).catch(w.fail)} disabled={w.busy} title={s.description}>
          <img src={coverUrl(s.cover)} alt=""/><span>{s.title}</span><small>{s.settings.mode==='adventure'?'文字冒险':'小说创作'}</small>
        </button>)}
      </div>
    </div>
  </Modal>
}
async function localCover(){
  const [file]=await chooseFiles('image/png,image/jpeg,image/webp')
  if(!file)return
  if(file.size>20*1024*1024)throw new Error('请选择 20 MB 以内的封面图片')
  const bitmap=await createImageBitmap(file)
  try{
    const scale=Math.min(1,2048/bitmap.width,1600/bitmap.height)
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(scale*bitmap.width))
    canvas.height=Math.max(1,Math.round(scale*bitmap.height))
    canvas.getContext('2d')!.drawImage(bitmap,0,0,canvas.width,canvas.height)
    return canvas.toDataURL('image/webp',.9)
  }finally{bitmap.close()}
}
export function Details(){
  const w=useStudio(),story=w.story
  const [fields,setFields]=useState(()=>({title:story.title,description:story.description,cover:story.cover,shelf:story.shelf,favorite:story.favorite}))
  return <Modal title="故事信息" footer={<>
    <Button variant="ghost" icon={Copy} onClick={()=>void w.duplicate(story.id).catch(w.fail)}>复制故事</Button>
    <span className="grow"/>
    <Button variant="primary" icon={Check} onClick={()=>{w.patch(fields);w.close()}}>保存</Button>
  </>}>
    <div className="stack">
      <Field label="标题"><input aria-label="标题" data-initial value={fields.title} onChange={e=>setFields({...fields,title:e.target.value})}/></Field>
      <Field label="简介" help="用于书库检索和场景介绍，不会自动发送给 AI。">
        <textarea rows={3} aria-label="简介" value={fields.description} onChange={e=>setFields({...fields,description:e.target.value})}/>
      </Field>
      <div className="field">
        <div className="field-heading"><span>封面</span><button className="text-action" onClick={()=>setFields({...fields,cover:''})}><X size={13}/>移除封面</button></div>
        <div className="covers">
          {[...covers,...(fields.cover.startsWith('data:')?[{id:fields.cover,label:'自选图片'}]:[])].map(v=>
            <button key={v.id.slice(0,30)} aria-label={v.label} title={v.label} aria-pressed={v.id===fields.cover} onClick={()=>setFields({...fields,cover:v.id})}><img src={coverUrl(v.id)} alt=""/></button>)}
          <button aria-label="本地上传封面" onClick={()=>void localCover().then(cover=>{if(cover)setFields(previous=>({...previous,cover}))}).catch(w.fail)}><ImagePlus/>本地图片</button>
        </div>
      </div>
      <Field label="所属书架">
        <Select label="所属书架" value={fields.shelf} options={[['','未归档'],...w.library.shelves.map(s=>[s.id,shelfPath(s,w.library.shelves)] as [string,string])]}
          onChange={shelf=>setFields({...fields,shelf})}/>
      </Field>
      <Toggle label="收藏这篇故事" value={fields.favorite} onChange={favorite=>setFields({...fields,favorite})}/>
      <small>创建于 {new Date(story.created).toLocaleString('zh-CN')}</small>
    </div>
  </Modal>
}
export function Shelves(){
  const w=useStudio()
  const shelves=w.library.shelves
  const [parent,setParent]=useState('')
  async function edit(item?:Shelf){
    const name=await w.ask(item?'重命名书架':'新建书架',item?'修改书架名称。':'新故事可归类到不同书架。',{label:'名称',initial:item?.name??'',confirm:'保存'})
    if(!name)return
    if(item)await w.shelves(shelves.map(s=>s.id===item.id?{...s,name}:s))
    else await w.shelves([...shelves,{id:uid(),name,parent}])
  }
  async function remove(s:Shelf){
    if(!await w.ask('删除书架？','《'+s.name+'》中的所有故事和子书架将移至上一级。',{danger:true,confirm:'移除书架'}))return
    await w.removeShelf(s)
    if(parent===s.id)setParent('')
  }
  return <Modal title="管理书架" footer={<Button icon={FolderPlus} variant="primary" onClick={()=>void edit().catch(w.fail)}>新建书架</Button>}>
    <div className="stack">
      <Field label="新书架位置">
        <Select label="新书架位置" value={parent} onChange={setParent} options={[['','书库根目录'],...shelves.map(s=>[s.id,shelfPath(s,shelves)] as [string,string])]}/>
      </Field>
      {!shelves.length&&<div className="empty"><FolderPlus size={28}/>还没有书架，可先新建一个。</div>}
      {shelves.map(s=><div className="row" key={s.id}>
        <div className="grow wrap">{shelfPath(s,shelves)} <small>· {w.library.stories.filter(a=>a.shelf===s.id&&!a.deleted).length} 篇</small></div>
        <IconButton label="重命名书架" icon={Pencil} onClick={()=>void edit(s).catch(w.fail)}/>
        <IconButton label="删除书架" icon={Trash2} onClick={()=>void remove(s).catch(w.fail)}/>
      </div>)}
    </div>
  </Modal>
}
export function Placeholders({imported}:{imported:Imported}){
  const w=useStudio()
  const [values,setValues]=useState(()=>Object.fromEntries(imported.placeholders.map(p=>[p.key,p.defaultValue])))
  const story=replacePlaceholders(imported.story,values)
  return <Modal title={'开始场景 · '+story.title} footer={<>
    <Button onClick={()=>void w.add([imported.story]).catch(w.fail)}>保留占位符</Button>
    <Button variant="primary" icon={ArrowRight} onClick={()=>void w.add([story]).catch(w.fail)}>创建故事</Button>
  </>}>
    <div className="stack"><p>{story.description||'填写占位内容后开始故事。'}</p>
      {imported.warning&&<p className="warning-text">{imported.warning}</p>}
      {imported.placeholders.map(p=><Field key={p.key} label={p.description||p.key}>
        <input aria-label={p.key} value={values[p.key]} onChange={e=>setValues({...values,[p.key]:e.target.value})}/>
      </Field>)}
      <h4>开篇预览</h4><p className="sample">{plain(story.doc.runs).slice(0,480)}</p>
    </div>
  </Modal>
}
export function Help(){
  const w=useStudio()
  return <Modal title="Sakura Writer" subtitle="独立的 NovelAI 小说写作客户端">
    <div className="stack">
      <div className="info-box"><Heart size={18}/>正文与设定保存在当前浏览器。要在其他设备接着写，可以导出故事或整库备份。</div>
      <h4>开始写作</h4>
      <p>在正文中直接输入，用 Ctrl + Enter 续写。选中片段打开写作工具，或用 Ctrl + Shift + Enter 从光标处接着写。重试会保留原有分支。</p>
      <h4>给 AI 的背景</h4>
      <p>长期背景放在记忆中，近期的文风和情节提示放在作者注。用设定集记录人物与地点，打开高级设置可预览实际上下文。</p>
      <h4>文字冒险</h4>
      <p>在右边切换故事模式，选择行动或说话。可以用 l 环顾四周、i 查看背包、x 加物品名检查物品，用 n、s、e、w 移动，结尾加 * 让 AI 接着补完。</p>
      <div className="row wrap"><Button onClick={()=>w.show('settings',{key:'hotkeys'})}>查看快捷键</Button><Button onClick={()=>w.show('settings',{key:'connection'})}>API 连接</Button><a href="https://docs.novelai.net/en/text/" target="_blank" rel="noreferrer">官方写作文档 ↗</a></div>
    </div>
  </Modal>
}
