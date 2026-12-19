import { useState } from 'react'
import { ArrowRight, BookCopy, Camera, Check, ClipboardCopy, FileArchive, FileCode2, FileText, NotebookTabs, type LucideIcon } from 'lucide-react'
import { createDoc } from '../core/manuscript'
import { download, downloadJson } from '../core/utils'
import { findPlaceholders, scenarioFile } from '../files/formats'
import { fileJob } from '../files/background'
import { markdown } from '../files/print'
import { Button, Field, Modal, Toggle, useStudio } from './common'

export function ExportDialog(){
  const w=useStudio()
  const [history,setHistory]=useState(true)
  const [title,setTitle]=useState(false)
  const [working,setWorking]=useState(false)
  const [scripts,setScripts]=useState(true)
  const name=w.story.title.trim()||'未命名故事'
  async function save(toClipboard=false){
    setWorking(true)
    try{
      const story={...w.story,scripts:scripts?w.story.scripts:[]}
      const blob=await fileJob({type:'story',story:history?story:{...story,doc:createDoc(w.doc.runs),titles:[]}})
      if(toClipboard)await copy(await blob.text())
      else download(blob,name+'.story')
    }finally{setWorking(false)}
  }
  const plain=(md=false)=>(title?(md?'# ':'')+name+'\n\n':'')+(md?markdown(w.doc.runs):w.text)
  async function copy(text:string){
    await navigator.clipboard.writeText(text)
    w.notify('已复制到剪贴板')
  }
  const choices:[LucideIcon,string,string,()=>void|Promise<void>][]=[
    [BookCopy,'故事文件','.story · 继续编辑',()=>save()],
    [NotebookTabs,'场景模板','.scenario · 支持占位符',()=>w.show('scenario')],
    [FileText,'纯文本','.txt · 当前稿件',()=>download(new Blob([plain()],{type:'text/plain;charset=utf-8'}),name+'.txt')],
    [FileCode2,'Markdown','.md · 保留正文格式',()=>download(new Blob([plain(true)],{type:'text/markdown;charset=utf-8'}),name+'.md')],
    [Camera,'导出长图','PNG / JPEG · 自动分页',()=>w.show('screenshot')],
    [ClipboardCopy,'复制正文','当前稿件的纯文本',()=>copy(plain())],
    [ClipboardCopy,'复制故事数据','复制完整 .story 数据',()=>save(true)],
    [FileArchive,'整库备份','ZIP · 含书架和回收站',()=>w.show('settings',{key:'data'})],
  ]
  return <Modal title="导出故事" subtitle={'《'+name+'》'}>
    <div className="stack">
      <div className="export-grid">
        {choices.map(([Icon,label,detail,action])=><button key={label} disabled={working} onClick={()=>{try{void Promise.resolve(action()).catch(w.fail)}catch(e){w.fail(e)}}}>
          <Icon size={22}/><span><b>{label}</b><small>{detail}</small></span><ArrowRight size={15}/>
        </button>)}
      </div>
      {working&&<small role="status">正在整理故事与编辑历史…</small>}
      <Toggle label="故事文件保留历史与分支" help="关闭后，导出的 .story 仅保留当前版本和写作设置。" value={history} onChange={setHistory}/>
      {!!w.story.scripts?.length&&<Toggle label="故事文件包含本篇脚本和存储" help="脚本存储可能有私人内容。分享前可以关闭。" value={scripts} onChange={setScripts}/>}
      <Toggle label="在纯文本与 Markdown 中加入标题" value={title} onChange={setTitle}/>
      <div className="info-box">故事文件和场景模板含记忆、作者注与隐藏的设定。分享时请留意个人内容。所有导出均不含 API 连接配置。</div>
    </div>
  </Modal>
}

export function ScenarioDialog(){
  const w=useStudio()
  const [entries,setFields]=useState(()=>findPlaceholders(w.story))
  const [title,setTitle]=useState(w.story.title)
  const [description,setDescription]=useState(w.story.description)
  const fields=findPlaceholders({...w.story,title,description}).map(p=>entries.find(e=>e.key===p.key)??p)
  const save=()=>{
    try{
      const data=scenarioFile({...w.story,title,description},fields)
      downloadJson(data,(title.trim()||'场景')+'.scenario')
      w.close()
    }catch(e){w.fail(e)}
  }
  return <Modal title="场景模板" subtitle="当前正文作为开篇，保留设定和生成参数，去掉原故事的修改历史。"
    footer={<Button variant="primary" icon={Check} disabled={!title.trim()} onClick={save}>导出场景</Button>}>
    <div className="stack">
      <Field label="场景名称"><input aria-label="场景名称" value={title} onChange={e=>setTitle(e.target.value)}/></Field>
      <Field label="简介"><textarea aria-label="场景简介" rows={2} value={description} onChange={e=>setDescription(e.target.value)}/></Field>
      <small>在正文、记忆、作者注或设定中使用 <code>{'$'+'{主角姓名}'}</code> 等占位符。场景导入时，读者可以填写这些内容。</small>
      <b>占位符 · {fields.length}</b>
      {fields.map((field,i)=><section key={field.key} className="group-card stack-sm">
        <code>{'$'+'{'+field.key+'}'}</code>
        <Field label="填写提示"><input aria-label="填写提示" value={field.description} onChange={e=>setFields(fields.map((p,j)=>j===i?{...p,description:e.target.value}:p))}/></Field>
        <Field label="默认内容"><input aria-label="默认内容" value={field.defaultValue} onChange={e=>setFields(fields.map((p,j)=>j===i?{...p,defaultValue:e.target.value}:p))}/></Field>
      </section>)}
      <Field label="开篇预览"><div className="sample">{w.text}</div></Field>
    </div>
  </Modal>
}
