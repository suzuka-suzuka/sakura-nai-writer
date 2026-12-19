import { useEffect, useRef, useState } from 'react'
import { AudioLines, BookOpenText, Check, ChevronDown, CloudDownload, Eye, EyeOff, HardDrive, Keyboard, KeyRound, Link2, LoaderCircle, LockKeyhole, Palette as PaletteIcon, PlugZap, RefreshCw, Settings2, SlidersHorizontal, Trash2 } from 'lucide-react'
import type { Endpoint, ModelSwitchStrategy, Palette, Preferences, Provider } from '../core/types'
import { defaultPreset, modelName, models, modern, palettes, preferences, presetsFor } from '../core/models'
import { modelDirectory, needsOpus, officialTier } from '../core/modelDirectory'
import { blankEndpoint, connectionFromDraft, providerLabels, withoutDiscovery } from '../core/endpoint'
import { probeConnection } from '../core/transport'
import { allStories, readEndpoint } from '../core/storage'
import { fileJob } from '../files/background'
import { download, downloadJson, errorText } from '../core/utils'
import { exportTheme, parseTheme } from '../files/theme'
import { Button, chooseFiles, chooseStories, Field, IconButton, Modal, Select, Slider, Tabs, Toggle, useStudio } from './common'
import { ModulePicker, PresetSelect, switchStrategies } from './Options'
import { ModelPicker } from './ModelPicker'
import { aliases, bindings, keyName } from './App'
import { ReaderSettings } from './Reader'
import { Voice } from './Voice'

function ConnectionModels({endpoint}:{endpoint:Endpoint}){
  const {listed,listedTitle,native}=modelDirectory(endpoint)
  const tier=officialTier(endpoint)
  function group(title:string,source:string,ids:string[]){
    return <section className="connection-group stack-sm" aria-label={title}>
      <div className="row apart"><h4>{title}</h4><small>{source} · {ids.length} 个</small></div>
      <div className="connection-models">{ids.map(id=><div key={id} className="connection-model">
        <div className="row wrap"><b>{modelName(id)}</b>
          {needsOpus(endpoint,id)&&tier!=='Opus'&&<small>需 Opus</small>}
        </div>
        {modelName(id)!==id&&<code>{id}</code>}
      </div>)}</div>
    </section>
  }
  return <>
    {listed.length?group(listedTitle,'接口返回',listed):
      <p className="hint">{endpoint.models?'兼容接口返回了空列表。':'未获取到兼容模型列表。'}仍可手动选择模型。</p>}
    {native.length>0&&group('NovelAI 原生模型','客户端内置',native)}
  </>
}

function Connection(){
  const w=useStudio()
  const {sakuraConfig:config}=w.state
  const sakuraUrl=config.url
  // Follow a late site config only until the user edits or selects a profile.
  const [edited,setDraft]=useState<Endpoint>()
  const draft=edited??w.endpoint
  const drafts=useRef<Partial<Record<Provider,Endpoint>>>({})
  const [show,setShow]=useState(false)
  const [checking,setChecking]=useState(false)
  const [switching,setSwitching]=useState(false)
  const [saving,setSaving]=useState(false)
  const locked=checking||switching||saving
  const [feedback,setFeedback]=useState<{error?:boolean;text:string}>()
  const resultsRef=useRef<HTMLDivElement>(null)
  const custom=draft.provider==='custom'
  const sakura=draft.provider==='sakura'
  const waiting=sakura&&!draft.url
  const official=draft.provider==='official'
  const ProviderIcon=custom?Link2:KeyRound
  const keyLabel=sakura?'Sakura Key':'API 密钥'
  const [controller]=useState(()=>new AbortController())
  useEffect(()=>()=>controller.abort(),[controller])
  useEffect(()=>{
    if(feedback)resultsRef.current?.scrollIntoView({block:'start'})
  },[feedback])
  async function select(provider:Provider){
    if(provider===draft.provider||locked||(provider==='sakura'&&!sakuraUrl))return
    if(!waiting)drafts.current[draft.provider]=draft
    setFeedback(undefined)
    setShow(false)
    const cached=drafts.current[provider]
    if(cached){setDraft(cached);return}
    setDraft(blankEndpoint(sakuraUrl,provider))
    if(!w.state.persistent)return
    setSwitching(true)
    try{
      const stored=await readEndpoint(provider,sakuraUrl)
      if(!controller.signal.aborted)setDraft(stored)
    }finally{setSwitching(false)}
  }
  function change(patch:Partial<Endpoint>){
    setFeedback(undefined)
    setDraft({...('key' in patch||'url' in patch?withoutDiscovery(draft):draft),...patch})
  }
  async function test(){
    setChecking(true)
    setFeedback(undefined)
    setDraft(withoutDiscovery(draft))
    try{
      const endpoint=connectionFromDraft(draft,sakuraUrl)
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(18000)])
      const next=await probeConnection(endpoint,signal)
      if(controller.signal.aborted)return
      setDraft(next)
      const inactive=official&&next.subscriptionActive===false
      const status=inactive?'订阅未激活':official&&next.tier===undefined?'未获取到订阅信息':'连接测试完成'
      setFeedback({error:inactive,text:[status,officialTier(next)].filter(Boolean).join(' · ')})
    }catch(e){setFeedback({error:true,text:errorText(e)})}
    finally{setChecking(false)}
  }
  async function save(){
    if(locked)return
    setSaving(true)
    try{
      const next=connectionFromDraft(draft,sakuraUrl)
      await w.connect(next)
      if(!controller.signal.aborted&&w.state.layers.at(-1)?.kind==='settings')w.close()
      w.notify('已保存 '+(custom?new URL(next.url).host:providerLabels[next.provider])+' 的接口配置')
    }catch(e){setFeedback({error:true,text:errorText(e)})}
    finally{setSaving(false)}
  }
  async function clear(){
    const ok=await w.ask('清除所有密钥？','移除此设备保存的 Sakura、NovelAI 官方和自定义接口密钥，故事与写作设置会保留。',{confirm:'清除密钥',danger:true})
    if(!ok)return
    await w.forget()
    drafts.current={}
    setDraft(undefined);setFeedback(undefined);setShow(false)
    w.notify('已清除密钥')
  }
  const header=<>
    <div><h3>API 连接</h3><p className="hint">续写时，密钥和故事上下文会发往下方地址。</p></div>
    <Field label="密钥类型">
      <div className="connection-type">
        {sakura?<img src="./sakura.svg" width="19" height="19" alt=""/>:<ProviderIcon size={19} aria-hidden/>}
        <Select label="密钥类型" value={draft.provider} disabled={locked} onChange={v=>void select(v as Provider).catch(w.fail)}
          options={[['sakura',providerLabels.sakura,!sakuraUrl],['official',providerLabels.official],['custom',providerLabels.custom]]}/>
      </div>
      {config.status==='loading'&&<div role="status" className="config-status">
        <LoaderCircle size={15} className="spin" aria-hidden/>
        <small>{config.attempt===1?'正在加载 Sakura 接口配置…':'正在重试 Sakura 接口配置（第 '+config.attempt+' 次请求）…'}</small>
      </div>}
      {config.status==='unavailable'&&<div role="status" className="config-status">
        <small className="warning-text">Sakura 接口配置不可用（{config.reason}）</small>
        <Button variant="ghost" icon={RefreshCw} disabled={locked} onClick={w.retryConfig}>重新加载</Button>
      </div>}
      {!custom&&!waiting&&<div className="fixed-host"><Link2 size={14} aria-hidden/>
        <input type="url" aria-label="服务地址" title={draft.url} readOnly value={draft.url}/>
      </div>}
      {official&&<small>订阅查询使用 image.novelai.net。</small>}
    </Field>
  </>
  if(waiting)return <div className="settings-pane stack connection-pane">{header}
    <p className="hint">地址加载完成后即可填写 Sakura Key。你也可以先选择官方或自定义接口。</p>
  </div>
  return <div className="settings-pane stack connection-pane">
    {header}
    {custom&&<Field label="服务地址" help="填写你信任的根地址，可带路径前缀。更改地址后需重新输入密钥。">
      <input aria-label="服务地址" type="url" spellCheck={false} autoComplete="off" value={draft.url} disabled={locked}
        onChange={e=>change({url:e.target.value,key:'',remember:false})}
        placeholder="https://relay.example.com"/>
    </Field>}
    {draft.url.startsWith('http://')&&<div className="warning-text">HTTP 无传输加密，只建议本机调试使用。</div>}
    <Field label={keyLabel} help={sakura?<>小说专用密钥以 <code>skr_</code> 开头，绘图密钥不可用。
      <span className="key-links"><a href="https://redeem.tenshimomone.com/" target="_blank" rel="noopener noreferrer">兑换密钥</a>
        <a href="https://naidoc.tenshimomone.com/novel/native" target="_blank" rel="noopener noreferrer">小说接入指南</a></span></>:
      custom?'使用该服务签发的小说密钥。只向可信的提供方发送稿件。':
      <>在 <a href="https://novelai.net/stories" target="_blank" rel="noreferrer">NovelAI</a> 的用户设置 → Account → Get Persistent API Token 获取。已有密钥可直接使用，重新生成会使旧密钥失效。</>}>
      <div className="secret-input">
        <input key={draft.provider} aria-label={keyLabel} type={show?'text':'password'} autoComplete="off" value={draft.key} spellCheck={false} disabled={locked}
          onChange={e=>change({key:e.target.value})} onKeyDown={e=>{if(e.key==='Enter')void save()}}
          placeholder={sakura?'skr_…':custom?'粘贴第三方小说 Key':'粘贴 Persistent API Token'}/>
        <IconButton icon={show?EyeOff:Eye} label={show?'隐藏密钥':'显示密钥'} disabled={switching||!draft.key} onClick={()=>setShow(!show)}/>
      </div>
    </Field>
    <Toggle label="在这台设备上记住密钥" help="关闭时仅在本页会话中保留。请勿在公用设备开启。" value={draft.remember}
      disabled={locked||!globalThis.crypto?.subtle||!w.state.persistent} onChange={remember=>change({remember})}/>
    <details className="connection-advanced" key={draft.provider} open={custom}>
      <summary><SlidersHorizontal size={15}/>高级连接设置<ChevronDown size={16}/></summary>
      <div className="stack">
        <Field label="请求协议" help={draft.protocol==='auto'?'GLM 与 Xialong 使用 /oa/v1/completions，其他模型使用 /ai/generate 或 /ai/generate-stream。':
          draft.protocol==='native'?'所有模型都使用 /ai/generate 和 /ai/generate-stream。':'所有模型都使用 /oa/v1/completions。'}>
          <Select label="请求协议" value={draft.protocol} disabled={locked} onChange={protocol=>change({protocol:protocol as Endpoint['protocol']})}
            options={[['auto','自动 · 跟随模型'],['native','NovelAI 原生生成'],['completions','NovelAI Completions']]}/>
        </Field>
        {draft.protocol!=='completions'&&<Field label="原生输入编码" help="只影响 /ai/generate 系列接口。Sakura 与官方默认用 Base64，部分第三方服务要求纯文本。">
          <Select label="原生输入编码" value={draft.nativeEncoding} disabled={locked} onChange={v=>change({nativeEncoding:v as Endpoint['nativeEncoding']})}
            options={[['text','纯文本 · use_string'],['tokens','Token 序列 · Base64']]}/>
        </Field>}
      </div>
    </details>
    <div className="info-box"><LockKeyhole size={16}/><span>密钥不会随故事导出。测试连接只查询模型和{official?'订阅信息':'上下文限额'}，不会发起续写。</span></div>
    {(draft.models!==undefined||draft.tier!==undefined)&&<div ref={resultsRef} className="connection-results stack">
      <ConnectionModels endpoint={draft}/>
    </div>}
    <div className="connection-actions stack-sm">
      {feedback&&<div role="status" className={feedback.error?'warning-text':'success-text'}>{feedback.text}</div>}
      <div className="row">
        <IconButton icon={Trash2} label="清除所有密钥" className="danger-text" disabled={locked} onClick={()=>void clear().catch(w.fail)}/>
        <span className="grow"/>
        <Button icon={Link2} busy={checking} disabled={locked} onClick={()=>void test()}>测试连接</Button>
        <Button icon={Check} variant="primary" busy={saving} disabled={locked} onClick={()=>void save()}>保存连接</Button>
      </div>
    </div>
  </div>
}
function InterfaceSettings(){
  const w=useStudio(),p=w.prefs
  return <div className="settings-pane stack">
    <h3>编辑器</h3>
    <Field label="正文字体"><Select label="正文字体" value={p.font} options={[['serif','衬线 · 宋体'],['sans','无衬线 · 黑体'],['mono','等宽字体'],['custom','自定义本机字体']]} onChange={font=>w.preferences({font:font as Preferences['font']})}/></Field>
    {p.font==='custom'&&<input value={p.customFont} placeholder="本机字体名称" onChange={e=>w.preferences({customFont:e.target.value})}/>}
    <p className="font-demo">月亮在海面上投下了一条窄窄的路。<br/>The night train crossed the bay.</p>
    <Slider label="字号" min={13} max={34} value={p.fontSize} onChange={fontSize=>w.preferences({fontSize})}/>
    <Slider label="行高" min={1.2} max={2.8} step={.05} value={p.lineHeight} onChange={lineHeight=>w.preferences({lineHeight})}/>
    <Slider label="段间距" min={0} max={2} step={.05} value={p.paragraphGap} onChange={paragraphGap=>w.preferences({paragraphGap})}/>
    <Slider label="正文最大宽度" min={480} max={1500} step={10} value={p.width} onChange={width=>w.preferences({width})}/>
    <Field label="对话高亮"><Select label="对话高亮" value={p.speech} options={[['none','关闭'],['dialogue','高亮引号内对话'],['narration','高亮引号外叙述']]} onChange={v=>w.preferences({speech:v as Preferences['speech']})}/></Field>
    <Toggle label="按文字来源着色" value={p.colorOrigins} onChange={colorOrigins=>w.preferences({colorOrigins})}/>
    {p.colorOrigins&&<div className="origins"><span>起始文本</span><span>手动输入</span><span>AI 生成</span><span>修改 AI</span></div>}
    <Toggle label="首行缩进两个字符" value={p.indent} onChange={indent=>w.preferences({indent})}/>
    <Toggle label="显示故事封面" value={p.showCover} onChange={showCover=>w.preferences({showCover})}/>
    <Toggle label="段落写作工具" help="鼠标移到段落上时，在左侧显示改写入口。" value={p.paragraphTools} onChange={paragraphTools=>w.preferences({paragraphTools})}/>
    <Toggle label="滑动打开侧栏" help="在触屏设备上，从左右边缘向内滑动打开书库或故事设置。" value={p.swipePanels} onChange={swipePanels=>w.preferences({swipePanels})}/>
    <Toggle label="常驻底部输入框" value={p.showInput} onChange={showInput=>w.preferences({showInput})}/>
    <Toggle label="打字机模式" help="在稿件下方留出滚动空间，方便将当前行置于屏幕中部。" value={p.typewriter} onChange={typewriter=>w.preferences({typewriter})}/>
    <Toggle label="浏览器拼写检查" value={p.spellcheck} onChange={spellcheck=>w.preferences({spellcheck})}/>
    <Toggle label="右键优先使用浏览器菜单" help="按住 Ctrl 右键可切换另一种菜单。" value={p.swapMenu} onChange={swapMenu=>w.preferences({swapMenu})}/>
  </div>
}
function AiSettings(){
  const w=useStudio(),p=w.prefs
  return <div className="settings-pane stack">
    <h3>AI 生成</h3>
    <Field label="模型切换策略" aside={<small>下次切换时生效</small>}>
      <div className="switch-strategies" role="radiogroup" aria-label="模型切换策略">
        {(Object.keys(switchStrategies) as ModelSwitchStrategy[]).map(id=>{
          const {label,hint}=switchStrategies[id]
          return <label key={id}>
            <input type="radio" name="model-switch" value={id} aria-label={label} aria-describedby={'strategy-'+id}
              checked={p.modelSwitchStrategy===id} onChange={()=>w.preferences({modelSwitchStrategy:id})}/>
            <span>{label}{id==='smart'&&<small className="recommended">推荐</small>}<small className="block" id={'strategy-'+id}>{hint}</small></span>
          </label>
        })}
      </div>
      <small>记忆、作者注、设定集、停止序列、禁用词和短语偏好始终跟随故事。</small>
    </Field>
    <hr/>
    <Toggle label="流式续写" help="在生成过程中逐段显示返回的文字。" value={p.stream} onChange={stream=>w.preferences({stream})}/>
    <Toggle label="自动滚动到新文字" value={p.alwaysScroll} onChange={alwaysScroll=>w.preferences({alwaysScroll})}/>
    <Toggle label="在句末结束" help="原生接口同时请求 generate_until_sentence，补全接口在客户端截取完整句子。" value={p.sentenceEnd} onChange={sentenceEnd=>w.preferences({sentenceEnd})}/>
    <Toggle label="裁掉结尾不完整的句子" value={p.trim} onChange={trim=>w.preferences({trim})}/>
    <Toggle label="遇到换行时停止" value={p.stopOnNewline} onChange={stopOnNewline=>w.preferences({stopOnNewline})}/>
    <hr/>
    <Toggle label="返回 Token 概率" help="由模型返回候选词与概率，部分第三方接口可能不提供。" value={p.logprobs>0} onChange={v=>w.preferences({logprobs:v?5:0})}/>
    {p.logprobs>0&&<>
      <Slider label="候选词数量" min={1} max={30} value={p.logprobs} onChange={logprobs=>w.preferences({logprobs})}/>
      <Toggle label="在编辑器内标记候选词" value={p.inlineProbabilities} onChange={inlineProbabilities=>w.preferences({inlineProbabilities})}/>
    </>}
    <hr/><ReaderSettings/>
  </div>
}
function Defaults(){
  const w=useStudio(),p=w.prefs
  const compatibleId=(model:string,id:string)=>presetsFor(model,w.library.presets).some(item=>item.id===id)?id:''
  const loreTarget=p.loreModel||w.settings.model
  return <div className="settings-pane stack">
    <h3>新故事默认值</h3>
    <p className="hint">这里的选择用于新建故事，已写的稿件保留各自配置。</p>
    <Field label="默认模型"><ModelPicker label="默认模型" value={p.model} onChange={model=>w.preferences({model,defaultPreset:compatibleId(model,p.defaultPreset),defaultModule:'vanilla'})}/></Field>
    <Field label="默认预设"><PresetSelect label="默认预设" model={p.model} value={defaultPreset(p.model,p.defaultPreset,w.library.presets).id} onChange={v=>w.preferences({defaultPreset:v.id})}/></Field>
    {!modern(p.model)&&<ModulePicker key={p.model} defaults model={p.model} value={p.defaultModule} onChange={defaultModule=>w.preferences({defaultModule})}/>}
    <Field label="设定集生成模型"><ModelPicker label="设定集生成模型" value={p.loreModel} extra={[['','跟随当前故事']]} onChange={loreModel=>w.preferences({loreModel,lorePreset:compatibleId(loreModel||w.settings.model,p.lorePreset)})}/></Field>
    <Field label="设定集生成预设"><Select label="设定集生成预设" value={compatibleId(loreTarget,p.lorePreset)} onChange={lorePreset=>w.preferences({lorePreset})}
      options={[['','跟随模型当前配置'],...presetsFor(loreTarget,w.library.presets).map(item=>[item.id,item.name] as [string,string])]}/></Field>
    <Toggle label="用示例引导设定生成" help="在设定生成要求中加入条目示例，适用于旧式续写模型。" value={p.legacyLore} onChange={legacyLore=>w.preferences({legacyLore})}/>
    {models.map(m=><div key={m.id}><b>{m.name}</b><small className="block">{m.description}</small></div>)}
  </div>
}
function Themes(){
  const w=useStudio(),p=w.prefs
  const palette=p.theme==='custom'?p.palette:palettes[p.theme]
  const [preview,setPreview]=useState<Palette>()
  async function load(){
    const [file]=await chooseFiles('.naiTheme,.json')
    if(!file)return
    setPreview(undefined)
    if(file.size>1024*1024)throw new Error('主题文件超过 1 MB')
    setPreview(parseTheme(JSON.parse((await file.text()).replace(/^\uFEFF/,''))))
  }
  return <div className="settings-pane stack">
    <h3>主题与配色</h3>
    <div className="theme-options">{([['midnight','樱夜'],['ink','墨金'],['paper','素笺']] as const).map(([id,label])=>
      <button key={id} aria-pressed={p.theme===id} onClick={()=>w.preferences({theme:id})} style={{background:palettes[id].canvas,color:palettes[id].text}}>
        <i style={{background:palettes[id].accent}}/>{label}
      </button>)}</div>
    <div className="row wrap">
      <Button className="grow" onClick={()=>void load().catch(w.fail)}>导入配色</Button>
      <Button className="grow" onClick={()=>downloadJson(exportTheme(palette),'Sakura Writer.naiTheme')}>导出配色</Button>
    </div>
    <small>支持 .naiTheme 的九种基础颜色。只读取纯色，忽略透明度、外部字体和自定义 CSS。</small>
    {preview&&<div className="theme-sample stack-sm">
      <div style={{color:preview.text,background:preview.canvas,borderColor:preview.panel}}>
        <b style={{color:preview.accent}}>配色预览</b> · 正文<br/>
        <span style={{color:preview.prompt}}>起始文本 </span><span style={{color:preview.user}}>手动输入 </span>
        <span style={{color:preview.ai}}>AI 生成 </span><span style={{color:preview.edit}}>修改 AI</span>
      </div>
      <div className="row"><Button className="grow" onClick={()=>setPreview(undefined)}>取消</Button>
        <Button variant="primary" className="grow" onClick={()=>{w.preferences({theme:'custom',palette:preview});setPreview(undefined)}}>应用配色</Button></div>
    </div>}
    <div className="row apart"><h4>自定义颜色</h4>
      {p.theme!=='custom'&&<button className="text-action" onClick={()=>w.preferences({theme:'custom'})}>使用已保存的配色</button>}
    </div>
    {([['panel','侧栏'],['canvas','编辑区'],['inset','输入框'],['accent','强调色'],['text','界面文字'],['prompt','起始文本'],['user','手动输入'],['ai','AI 生成'],['edit','修改 AI']] as [keyof Palette,string][]).map(([key,label])=>
      <label key={key} className="row apart">{label}<input type="color" value={palette[key]} onChange={e=>w.preferences({theme:'custom',palette:{...palette,[key]:e.target.value}})}/></label>)}
    <Button onClick={()=>w.preferences({theme:'midnight',palette:preferences.palette})}>恢复默认配色</Button>
  </div>
}

export function Shortcuts(){
  const w=useStudio()
  const [listening,setListening]=useState('')
  return <div className="settings-pane stack">
    <h3>快捷键</h3>
    <small>点击按键后录入新的组合键。Mac 上可以使用 ⌘ 代替 Ctrl。也支持下列 NovelAI 常用组合键。</small>
    <div className="chips wrap">{Object.entries(aliases).map(([key,id])=><span key={key}>{key} · {bindings[id][0]}</span>)}</div>
    {Object.entries(bindings).map(([id,[label,code]])=><div key={id} className="row apart"><span>{label}</span>
      <button className="binding" onBlur={()=>setListening('')} onClick={()=>setListening(id)} onKeyDown={e=>{
        if(id!==listening||['Control','Alt','Shift','Meta'].includes(e.key))return
        e.preventDefault();e.stopPropagation()
        if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.key!=='Escape'){w.notify('请使用 Ctrl 或 Alt 组合键',true);return}
        const name=keyName(e.nativeEvent)
        if(Object.keys(bindings).some(k=>k!==id&&(w.prefs.hotkeys[k]??bindings[k][1])===name)){w.notify('此快捷键已分配给其他操作',true);return}
        w.preferences({hotkeys:{...w.prefs.hotkeys,[id]:name}});setListening('')
      }}>{listening===id?'请按组合键…':w.prefs.hotkeys[id]??code}</button>
    </div>)}
    <Button onClick={()=>w.preferences({hotkeys:{}})}>恢复默认快捷键</Button>
  </div>
}
function DataSettings(){
  const w=useStudio()
  const [working,setWorking]=useState(false)
  const [usage,setUsage]=useState('')
  useEffect(()=>{void navigator.storage?.estimate().then(v=>setUsage(((v.usage??0)/1024/1024).toFixed(1)+' MB')).catch(()=>{})},[])
  async function backup(){
    setWorking(true)
    try{
      if(!await w.flush())return
      const data=await fileJob({type:'backup',stories:await allStories(),library:w.library,scripts:w.state.globalScripts})
      download(data,'Sakura-Writer-'+new Date().toISOString().slice(0,10)+'.zip')
    }finally{setWorking(false)}
  }
  return <div className="settings-pane stack">
    <h3>本地数据</h3>
    <div className="info-box"><HardDrive size={20}/><div>本机 {w.library.stories.length} 篇故事，{w.library.shelves.length} 个书架。<br/>{usage&&'站点已用空间 '+usage}</div></div>
    <p>稿件保存在当前浏览器的 IndexedDB 中。清除站点数据、换域名或换设备后，需要从备份恢复。</p>
    <p className="hint">ZIP 包含所有分支、回收站、书架、自定义预设和脚本数据，不含 API 设置与密钥。导入时创建故事副本，并停用导入的脚本。</p>
    <Button variant="primary" icon={CloudDownload} disabled={!w.state.persistent} busy={working} onClick={()=>void backup().catch(w.fail)}>下载整库备份</Button>
    <Button onClick={()=>chooseStories(w)}>导入故事或恢复 ZIP</Button>
  </div>
}
export function Settings({initial='connection',text}:{initial?:string;text?:string}){
  const [tab,setTab]=useState(initial)
  return <Modal title="用户设置" width="wide" className="settings-dialog">
    <div className="split-layout">
      <Tabs className="vertical" active={tab} items={[['connection','API 连接',PlugZap],['interface','编辑器',BookOpenText],['ai','AI 生成',SlidersHorizontal],
        ['defaults','默认值',Settings2],['theme','主题',PaletteIcon],['voice','语音',AudioLines],['hotkeys','快捷键',Keyboard],['data','本地数据',HardDrive]]} onChange={setTab}/>
      <div className="split-content scroll" key={tab}>{tab==='connection'?<Connection/>:tab==='interface'?<InterfaceSettings/>:tab==='defaults'?<Defaults/>:tab==='ai'?<AiSettings/>:
        tab==='voice'?<Voice text={text}/>:tab==='theme'?<Themes/>:tab==='hotkeys'?<Shortcuts/>:<DataSettings/>}</div>
    </div>
  </Modal>
}
