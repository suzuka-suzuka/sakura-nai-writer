import { useEffect, useRef, useState } from 'react'
import { Check, CodeXml, Download, FileUp, Play, Plus, ShieldCheck, Trash2, X } from 'lucide-react'
import { codeLimit, exampleScript, parseScript, scriptsSuspended, type UserScript } from '../scripts/model'
import { manualScript } from '../scripts/runner'
import { applyScriptText, withScriptSettings } from '../scripts/bridge'
import { downloadJson, errorText } from '../core/utils'
import { Button, chooseFiles, Field, Fold, IconButton, Modal, NumberBox, Select, Tabs, Toggle, useStudio } from './common'

function Configuration({item,onChange}:{item:UserScript;onChange:(next:UserScript)=>void}){
  return item.script.config.map(f=>{
    const v=item.config[f.name]??f.default
    const set=(value:typeof v)=>onChange({...item,config:{...item.config,[f.name]:value}})
    if(f.type==='boolean')return <Toggle key={f.name} label={f.prettyName} help={f.description} value={!!v} onChange={set}/>
    return <Field key={f.name} label={f.prettyName} help={f.description}>
      {f.type==='number'?<NumberBox label={f.prettyName} min={f.min??-1e8} max={f.max??1e8} step={10**(-Math.min(6,f.decimal??0))} value={Number(v)} onChange={set}/>
      :f.options.length?<Select label={f.prettyName} options={f.options.map((o,i)=>[String(i),o.label])} value={String(f.options.findIndex(o=>o.value===v))} onChange={k=>set(f.options[+k].value)}/>
      :f.multiline?<textarea aria-label={f.prettyName} rows={3} value={String(v)} onChange={e=>set(e.target.value)}/>
      :<input aria-label={f.prettyName} value={String(v)} onChange={e=>set(e.target.value)}/>}
    </Field>
  })
}

type Report=Awaited<ReturnType<typeof manualScript>>
function Preview({report}:{report:Report}){
  const {changes,result,next,original}=report
  const labels={text:'正文',title:'标题',description:'简介',memory:'记忆',note:'作者注',system:'系统提示',prefill:'预填',lorebook:'设定集',parameters:'参数'}
  return <div className="stack">
    <div className="info-box"><Check size={17}/><div>{changes.length?'待应用到'+changes.join('、'):'脚本已运行，没有需要应用的改动。'}
      {result.hooks.length>0&&<div>已注册 {result.hooks.join('、')}。启用自动运行后会响应相应事件。</div>}</div></div>
    {(Object.keys(labels) as (keyof typeof labels)[]).filter(k=>next[k]!==original[k]).map(k=><Field label={labels[k]} key={k}>
      <textarea aria-label={labels[k]+'预览'} rows={k==='text'?10:4} readOnly value={typeof next[k]==='string'?next[k]:JSON.stringify(next[k],null,2)}
        ref={el=>{if(el&&k==='text'&&next.text.startsWith(original.text))el.scrollTop=el.scrollHeight}}/>
    </Field>)}
    {changes.includes('脚本存储')&&<Field label="脚本存储"><pre className="sample">{JSON.stringify(result.storage,null,2)}</pre></Field>}
    {result.log.length>0&&<Field label="运行日志"><pre className="sample">{result.log.join('\n')}</pre></Field>}
    {changes.length>0&&<small>应用后，正文可以在历史中撤销。其他设置和脚本存储会直接更新。</small>}
  </div>
}
export function ScriptDialog(){
  const w=useStudio()
  const [scope,setScope]=useState('story')
  const global=scope==='global'
  const items=global?w.state.globalScripts:w.story.scripts??[]
  const [id,setId]=useState('')
  const item=items.find(i=>i.containerId===id)??items[0]
  const [report,setReport]=useState<Report>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const running=useRef<AbortController|null>(null)
  useEffect(()=>()=>running.current?.abort(),[])
  const choose=(id:string)=>{
    running.current?.abort()
    setReport(undefined)
    setError('')
    setId(id)
  }
  const add=(next:UserScript)=>{
    w.setScripts([...items,next],global)
    choose(next.containerId)
  }
  const change=(next:UserScript)=>{
    setReport(undefined)
    setError('')
    w.setScripts(items.map(s=>s===item?next:s),global)
  }
  const edit=(patch:Partial<UserScript['script']>)=>change({...item,isEnabled:patch.code==null?item.isEnabled:false,script:{...item.script,...patch,updatedAt:Date.now()}})
  async function openFile(){
    const file=(await chooseFiles('.naiscript,.js,.ts,.json'))[0]
    if(!file)return
    if(file.size>3*1024*1024)throw new Error('请导入 3 MB 内的脚本文件')
    const text=await file.text()
    add(parseScript(/\.(js|ts)$/i.test(file.name)?text:JSON.parse(text),file.name.replace(/\.[^.]+$/,'')))
    w.notify('已导入，脚本处于停用状态')
  }
  async function run(){
    const controller=new AbortController()
    running.current=controller
    setBusy(true);setError('');setReport(undefined)
    try{
      const preview=await manualScript(item,w.story,w.state.selection,controller.signal)
      if(!controller.signal.aborted)setReport(preview)
    }catch(e){if(!controller.signal.aborted)setError(errorText(e))}
    finally{running.current=null;setBusy(false)}
  }
  function apply(){
    if(!report||w.busy)return
    const {next,result}=report
    const doc=applyScriptText(w.doc,next.text,'脚本 · '+item.script.name)
    change({...item,storage:result.storage})
    w.patch({doc,title:next.title,description:next.description,settings:withScriptSettings(w.settings,next)})
    w.close()
    w.notify('已应用脚本改动')
  }
  async function toggle(value:boolean){
    if(value&&!await w.ask('启用脚本「'+item.script.name+'」？',(global?'本机所有故事':'当前故事')+'的续写和上下文预览会自动运行此脚本。它可以读取正文和设定，改变发送给模型的内容及生成结果。请先查看代码。',{confirm:'启用脚本'}))return
    change({...item,isEnabled:value})
  }
  async function remove(){
    if(!await w.ask('删除脚本？','「'+item.script.name+'」及其存储的数据会一并删除。',{danger:true,confirm:'删除'}))return
    w.setScripts(items.filter(s=>s!==item),global);choose('')
  }
  return <Modal title="用户脚本" width="wide" className="script-dialog" subtitle="支持部分 NovelAI 脚本接口 · TypeScript / JavaScript"
    footer={<>
      {item&&<>
        <IconButton label="导出脚本" icon={Download} onClick={()=>downloadJson(item.script,(item.script.name||'script')+'.naiscript')}/>
        <IconButton label="删除脚本" icon={Trash2} disabled={busy} onClick={()=>void remove()}/>
        <span className="grow"/>
        {busy?<Button icon={X} onClick={()=>running.current?.abort()}>停止</Button>:report?<><Button onClick={()=>setReport(undefined)}>返回</Button>
          <Button variant="primary" icon={Check} disabled={!report.changes.length} onClick={apply}>应用改动</Button></>:
          <Button variant="primary" icon={Play} disabled={scriptsSuspended||!item.script.code.trim()||w.busy} onClick={()=>void run()}>运行预览</Button>}
      </>}
      {!item&&<Button variant="primary" onClick={()=>w.close()}>完成</Button>}
    </>}>
    <div className="split-layout">
      <div className="script-nav stack-sm scroll">
        <Tabs active={scope} items={[['story','本篇'],['global','全局']]} className="segmented" onChange={v=>{choose('');setScope(v)}}/>
        <div className="row">
          <Button icon={Plus} onClick={()=>add(parseScript(''))}>新建</Button>
          <Button icon={FileUp} onClick={()=>void openFile().catch(w.fail)}>导入</Button>
        </div>
        {items.length>0&&<Select label="选择脚本" className="script-compact" value={item.containerId} options={items.map(i=>[i.containerId,(i.isEnabled?'● ':'')+(i.script.name||'未命名脚本')])} onChange={choose}/>}
        <div className="stack-sm script-list">
          {items.map(i=><button key={i.containerId} aria-pressed={i===item} onClick={()=>choose(i.containerId)}>
            <span>{i.script.name||'未命名脚本'}</span><small>{i.isEnabled?'已启用':'已停用'}</small>
          </button>)}
        </div>
      </div>
      <div className="split-content scroll stack" key={item?.containerId+(report?'report':'source')}>
        {scriptsSuspended&&<div className="warning-text">当前网址包含 noscript=true，脚本不会运行。</div>}
        {error&&<div role="alert" className="info-box warning-text">{error}</div>}
        {!item?<div className="stack">
          <h3>{global?'本机所有故事':'仅在本篇使用'}</h3>
          <div className="info-box"><ShieldCheck size={18}/><span>脚本在本地隔离运行，无法直接联网或读取密钥。手动运行可以先看结果。导入脚本后，请先检查代码再启用自动运行。</span></div>
          <Field label="从示例开始">
            <Button icon={CodeXml} onClick={()=>add(exampleScript(false))}>插入分场符</Button>
            <small>手动运行，在文末加一个可以自定义的符号。</small>
          </Field>
          <Field label="生成事件">
            <Button icon={CodeXml} onClick={()=>add(exampleScript(true))}>续写风格提示</Button>
            <small>自动运行时，临时在作者注中加入风格要求。</small>
          </Field>
          <small>可以导入 .naiscript、.ts 或 .js 文件。脚本界面扩展、独立请求和第三方模块尚未支持。</small>
        </div>:report?<Preview report={report}/>:<>
          <Field label="脚本名称">
            <input aria-label="脚本名称" disabled={busy} value={item.script.name} maxLength={160} onChange={e=>edit({name:e.target.value})}/>
          </Field>
          <Toggle label="自动运行" value={item.isEnabled} disabled={busy||scriptsSuspended} onChange={on=>void toggle(on)}
            help={(global?'作用于本机所有故事。':'仅作用于本篇。')+'预览上下文和续写时运行，修改代码后会停用。'}/>
          {!busy&&<Configuration item={item} onChange={change}/>}
          <Field label="脚本代码" help="预览只执行顶层代码和加载事件。自动运行时对稿件设置的改动只影响当次生成。">
            <textarea aria-label="脚本代码" className="script-code" rows={10} value={item.script.code} disabled={busy} maxLength={codeLimit}
              spellCheck={false} autoCapitalize="off" onChange={e=>edit({code:e.target.value})}/>
          </Field>
          <Fold label="脚本信息与存储">
            <Field label="作者"><input aria-label="脚本作者" value={item.script.author} onChange={e=>edit({author:e.target.value})}/></Field>
            <Field label="版本"><input aria-label="脚本版本" value={item.script.version} onChange={e=>edit({version:e.target.value})}/></Field>
            <Field label="说明"><textarea aria-label="脚本说明" value={item.script.description} onChange={e=>edit({description:e.target.value})}/></Field>
            <Button disabled={!Object.keys(item.storage).length} onClick={()=>void w.ask('清除脚本存储？','这会清除此脚本保存的数据。',{danger:true,confirm:'清除'}).then(ok=>{if(ok)change({...item,storage:{}})})}>清空脚本存储</Button>
          </Fold>
        </>}
      </div>
    </div>
  </Modal>
}
