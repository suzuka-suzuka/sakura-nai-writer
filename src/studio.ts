import type { Action, ContextInput, Direction, Endpoint, Library, Manuscript, Operation, Preferences, Preset, Probability, RequestPlan, SelectionRange, Shelf, Story, StorySummary } from './core/types'
import { preferences, defaultEndpoint, editDirection, presetsFor, switchModel } from './core/models'
import { blankEndpoint, loadSakuraConfig, type SakuraConfig } from './core/endpoint'
import { createStory, duplicateStory, summary } from './core/story'
import { applyChange, change, createDoc, jump, length, plain, redo, replace, run, storyStep, undo } from './core/manuscript'
import { errorText } from './core/utils'
import { preview as previewRequest, write } from './core/engine'
import { scriptsSuspended, type UserScript } from './scripts/model'
import type { ScriptPipeline } from './scripts/runner'
import { clearKeys, ConflictError, destroyStory, openLibrary, persistEndpoint, readActiveProfile, readPrefs, readStory, saveSetting, saveStories, setting } from './core/storage'
import type { Imported } from './files/formats'
import { fileJob } from './files/background'
import { adventureInput, type InputMode } from './core/adventure'

export type ModalKind='settings'|'new'|'details'|'lore'|'context'|'placements'|'export'|'screenshot'|'stats'|'tokenizer'|'history'|'probabilities'|'tool'|'inspiration'|'title'|'expand'|'scenario'|'placeholders'|'help'|'presets'|'ephemeral'|'bias'|'shelves'|'outline'|'confirm'|'scripts'
export interface Layer {
  kind:ModalKind
  key?:string
  text?:string
  range?:SelectionRange
  imported?:Imported
  prompt?:{title:string;message:string;label?:string;initial?:string;confirm?:string;danger?:boolean;resolve:(value:string|null)=>void}
}
export interface EditorHandle {
  focus:()=>void
  select:(from:number,to?:number)=>void
  insert:(text:string)=>void
  find:()=>void
  format:(mask:number)=>void
  selected:()=>SelectionRange
}
type Running={action:Action;partial:string;preview?:Manuscript;controller:AbortController}
const configRetryDelays=[800,2400]
export interface State {
  ready:boolean
  persistent:boolean
  saving:'saved'|'dirty'|'writing'|'failed'
  saveError:string
  library:Library
  story:Story
  prefs:Preferences
  sakuraConfig:SakuraConfig
  endpoint:Endpoint
  globalScripts:UserScript[]
  reading?:{name:string;controller:AbortController}
  layers:Layer[]
  notice?:{text:string;error:boolean}
  running?:Running
  last?:{plan:RequestPlan;probabilities:Probability[];node?:string;answer?:string}
  selection:SelectionRange
  panel:'story'|'advanced'|'sampling'
  drawer:'left'|'right'|null
  toolbar:boolean
  focus:boolean
  speech:boolean
  reader?:{text:string;controller?:AbortController}
}
export class Studio {
  state:State={
    ready:false,persistent:true,saving:'saved',saveError:'',library:{stories:[],shelves:[],presets:[]},story:createStory(),prefs:preferences,
    sakuraConfig:{status:'unavailable',url:null,reason:'尚未加载',retryable:true},
    endpoint:defaultEndpoint,globalScripts:[],layers:[],selection:{from:0,to:0},panel:'story',drawer:null,toolbar:true,focus:false,speech:false,
  }
  get story(){return this.state.story}
  get doc(){return this.story.doc}
  get settings(){return this.story.settings}
  private textCache?:{runs:Manuscript['runs'];text:string}
  get text(){
    const runs=this.doc.runs
    if(this.textCache?.runs!==runs)this.textCache={runs,text:plain(runs)}
    return this.textCache.text
  }
  get library(){return this.state.library}
  get prefs(){return this.state.prefs}
  get endpoint(){return this.state.endpoint}
  get enabledScripts(){
    return scriptsSuspended?[]:[...this.state.globalScripts,...(this.story.scripts??[])].filter(s=>s.isEnabled)
  }
  get busy(){return !!this.state.running}
  editor?:EditorHandle
  sendInput?:()=>void
  speak?:(text:string,enqueue?:boolean)=>void
  stopSpeech?:()=>void
  private listeners=new Set<()=>void>()
  private ephemeralStories=new Map<string,Story>()
  private timer?:ReturnType<typeof setTimeout>
  private saveTimer?:ReturnType<typeof setTimeout>
  private saving?:Promise<boolean>
  private initialized=false
  private pending=false
  private channel?:BroadcastChannel
  private connectionMode:'default'|'match'|'fixed'='default'
  private configRequest?:AbortController
  private configRetry?:ReturnType<typeof setTimeout>
  subscribe=(notify:()=>void)=>{ this.listeners.add(notify);return ()=>{this.listeners.delete(notify)} }
  dispose(){
    this.cancelConfig()
    if(typeof window!=='undefined'){
      window.removeEventListener('online',this.retryConfig)
      window.removeEventListener('offline',this.offline)
    }
    clearTimeout(this.timer)
    clearTimeout(this.saveTimer)
    this.channel?.close()
    this.stop()
    this.state.reading?.controller.abort()
    this.state.reader?.controller?.abort()
    this.stopSpeech?.()
    this.listeners.clear()
  }
  snapshot=()=>this.state
  update(changes:Partial<State>){
    this.state={...this.state,...changes}
    for(const notify of this.listeners)notify()
  }
  // A late config may choose the first-run default or relabel a matching
  // saved URL. It must never move credentials or overwrite a new connection.
  private endpointFor(config:SakuraConfig,endpoint=this.endpoint):Endpoint{
    if(this.connectionMode==='fixed')return endpoint
    if(this.connectionMode==='match')return {...endpoint,provider:endpoint.url===config.url?'sakura':'custom'}
    return config.status==='loading'?blankEndpoint(null,'sakura'):blankEndpoint(config.url)
  }
  private setConfig(sakuraConfig:SakuraConfig){
    this.update({sakuraConfig,endpoint:this.endpointFor(sakuraConfig)})
  }
  private cancelConfig(){
    clearTimeout(this.configRetry)
    this.configRequest?.abort()
    this.configRequest=undefined
  }
  private offline=()=>{
    if(this.state.sakuraConfig.status==='ready')return
    this.cancelConfig()
    this.setConfig({status:'unavailable',url:null,reason:'当前离线，联网后会自动重试',retryable:true})
  }
  retryConfig=()=>{
    if(this.configRequest||this.state.sakuraConfig.status==='ready')return
    clearTimeout(this.configRetry)
    void this.fetchConfig(1)
  }
  private async fetchConfig(attempt:number){
    const request=new AbortController()
    this.configRequest=request
    this.setConfig({status:'loading',url:null,attempt})
    const config=await loadSakuraConfig(request.signal)
    if(request.signal.aborted)return
    this.configRequest=undefined
    const delay=configRetryDelays[attempt-1]
    if(config.status==='unavailable'&&config.retryable&&delay!==undefined){
      if(navigator.onLine===false){this.offline();return}
      this.configRetry=setTimeout(()=>void this.fetchConfig(attempt+1),delay)
    }else this.setConfig(config)
  }
  async init(){
    if(this.initialized)return
    this.initialized=true
    if(typeof window!=='undefined'){
      window.addEventListener('online',this.retryConfig)
      window.addEventListener('offline',this.offline)
      this.retryConfig()
    }
    try{
      const [library,prefs,profile,id,globalScripts]=await Promise.all([openLibrary(),readPrefs(),readActiveProfile(),setting('current',''),setting<UserScript[]>('scripts',[])])
      const recent=library.stories.filter(s=>!s.deleted).sort((a,b)=>b.updated-a.updated)
      const current=recent.find(s=>s.id===id)??recent[0]
      const story=current?await readStory(current.id):undefined
      if(profile)this.connectionMode=profile.matchSakura?'match':'fixed'
      const endpoint=this.endpointFor(this.state.sakuraConfig,profile?.endpoint)
      this.update({ready:true,library,prefs,endpoint,globalScripts,story:story??createStory('未命名故事','',prefs,library.presets)})
      if(typeof BroadcastChannel==='function'){
        try{
          this.channel=new BroadcastChannel('sakura-writer:changes')
          this.channel.onmessage=()=>void this.refresh()
        }catch{ /* IndexedDB revision checking also works without cross-tab notifications. */ }
      }
    }catch(e){
      this.update({ready:true,persistent:false,saving:'failed',saveError:'浏览器存储不可用，当前稿件只在内存中，请及时导出。'+errorText(e)})
    }
  }
  private async refresh(){
    try{
      const library=await openLibrary()
      const current=library.stories.find(s=>s.id===this.story.id)
      if(current&&current.revision!==this.story.revision&&!this.pending&&!this.saving&&!this.busy&&!this.state.layers.length){
        const latest=await readStory(current.id)
        if(latest && latest.id===this.story.id&&!this.pending&&!this.busy){
          if(!latest.deleted)this.update({story:latest,last:undefined})
          else this.notify('另一页已把本篇移入回收站。继续修改会另存为副本。')
        }
      }
      this.update({library})
    }catch(e){this.notify(errorText(e),true)}
  }
  notify(text:string,error=false){
    clearTimeout(this.timer)
    this.update({notice:{text,error}})
    this.timer=setTimeout(()=>this.update({notice:undefined}),error?8000:3400)
  }
  fail=(error:unknown)=>this.notify(errorText(error),true)
  show(kind:ModalKind,props:Omit<Layer,'kind'>={}){
    this.update({layers:[...this.state.layers,{kind,...props}]})
  }
  close(){
    const current=this.state.layers.at(-1)
    if(current?.prompt)current.prompt.resolve(null)
    this.update({layers:this.state.layers.slice(0,-1)})
  }
  closeAll(){this.update({layers:[],drawer:null})}
  ask(title:string,message:string,options:Partial<NonNullable<Layer['prompt']>>={}){
    return new Promise<string|null>(resolve=>this.show('confirm',{prompt:{title,message,...options,resolve}}))
  }
  requestConnection(){
    if(this.endpoint.key)return true
    this.show('settings',{key:'connection'})
    this.notify('填写 API 密钥后即可使用 AI，手动写作无需连接')
    return false
  }
  private async localSetting<T>(key:string,value:T){
    if(!this.state.persistent)return
    try{await saveSetting(key,value)}
    catch{this.notify('浏览器未能保存设置，请检查可用空间',true)}
  }
  preferences(patch:Partial<Preferences>){
    const prefs={...this.prefs,...patch}
    if(patch.readerMode==='off')this.dismissReader()
    if(patch.voiceSource&&patch.voiceSource!==this.prefs.voiceSource)this.stopSpeech?.()
    this.update({prefs})
    void this.localSetting('preferences',prefs)
  }
  async connect(endpoint:Endpoint){
    if(this.state.persistent)await persistEndpoint(endpoint,this.state.sakuraConfig.url)
    this.connectionMode='fixed'
    this.dismissReader()
    this.stopSpeech?.()
    this.update({endpoint,last:undefined})
  }
  async forget(){
    if(this.state.persistent)await clearKeys()
    this.dismissReader()
    this.stopSpeech?.()
    this.connectionMode='default'
    this.update({endpoint:this.endpointFor(this.state.sakuraConfig),last:undefined})
  }
  private async store(stories:Story[]){
    let saved:Story[]
    if(this.state.persistent)saved=await saveStories(stories)
    else{
      saved=stories
      stories.forEach(s=>this.ephemeralStories.set(s.id,s))
    }
    const ids=new Set(saved.map(s=>s.id))
    this.update({library:{...this.library,stories:[...saved.map(summary),...this.library.stories.filter(s=>!ids.has(s.id))]}})
    this.channel?.postMessage(true)
    return saved
  }
  patch(patch:Partial<Story>){
    const story={...this.story,...patch,updated:Date.now()}
    this.pending=true
    this.update({story,saving:this.state.persistent?'dirty':'failed'})
    clearTimeout(this.saveTimer)
    this.saveTimer=setTimeout(()=>void this.flush(),400)
  }
  configure(patch:Partial<Direction>){
    this.patch({settings:editDirection(this.settings,patch)})
  }
  changeModel(model:string){
    if(model!==this.settings.model)this.patch({settings:switchModel(this.settings,model,this.library.presets,this.prefs.modelSwitchStrategy)})
  }
  setDoc(doc:Manuscript){
    if(this.busy||this.doc===doc)return
    this.patch({doc})
  }
  undo(){this.setDoc(undo(this.doc))}
  redo(){this.setDoc(redo(this.doc))}
  async flush():Promise<boolean>{
    clearTimeout(this.saveTimer)
    if(this.saving){if(!await this.saving)return false}
    if(!this.pending)return true
    const work=this.persist()
    this.saving=work
    let success=false
    try{success=await work}finally{if(this.saving===work)this.saving=undefined}
    if(success&&this.pending)return this.flush()
    return success
  }
  private async persist(){
    const source=this.story
    this.pending=false
    this.update({saving:this.state.persistent?'writing':'failed'})
    try{
      let saved:Story
      try{[saved]=await this.store([source])}
      catch(e){
        if(!(e instanceof ConflictError))throw e
        const fresh=await openLibrary()
        this.update({library:fresh})
        ;[saved]=await this.store([duplicateStory(source,source.title+' · 本页副本')])
        await this.localSetting('current',saved.id)
        this.notify('另一页也修改了这篇故事，已将本页内容另存为副本',true)
      }
      if(this.story.id===source.id){
        this.update({story:{...this.story,revision:saved.revision,id:saved.id,title:this.story.title===source.title?saved.title:this.story.title},
          saving:this.state.persistent?this.pending?'dirty':'saved':'failed',saveError:this.state.persistent?'':this.state.saveError})
      }
      return true
    }catch(e){
      this.pending=true
      this.update({saving:'failed',saveError:'保存失败，请先导出稿件。'+errorText(e)})
      return false
    }
  }
  private async load(id:string){ return this.state.persistent?readStory(id):this.ephemeralStories.get(id) }
  private select(story:Story) {
    this.dismissReader()
    this.stopSpeech?.()
    this.update({story,layers:[],drawer:null,last:undefined,selection:{from:0,to:0},panel:'story'})
    void this.localSetting('current',story.id)
  }
  async open(id:string){
    if(this.busy){this.notify('请先停止当前生成');return}
    if(!await this.flush())return
    const story=await this.load(id)
    if(story&&!story.deleted)this.select(story)
    else this.notify('找不到该故事，请重新打开书库',true)
  }
  async add(stories:Story[],select=true){
    if(this.busy||!await this.flush())return
    const items=await this.store(stories)
    const active=items.find(s=>!s.deleted)
    if(select&&active)this.select(active)
  }
  async duplicate(id:string,scenario=false){
    if(!await this.flush())return
    const original=this.story.id===id?this.story:await this.load(id)
    if(!original)return
    const copy=duplicateStory(original)
    if(scenario){
      copy.doc=createDoc(plain(copy.doc.runs))
      copy.titles=[]
    }
    await this.add([copy])
  }
  async changeMeta(id:string,patch:Partial<StorySummary>){
    if(id===this.story.id){this.patch(patch);return}
    const loaded=await this.load(id)
    if(loaded)await this.store([{...loaded,...patch}])
  }
  async trash(id:string,permanent=false){
    if(this.busy||!await this.flush())return
    const story=this.story.id===id?this.story:await this.load(id)
    if(!story)return
    const ok=await this.ask(permanent?'永久删除故事？':'移到回收站？','《'+(story.title||'未命名故事')+'》'+(permanent?'及其所有分支将永久删除。':'可以在书库的回收站中恢复。'),
      {confirm:permanent?'永久删除':'移到回收站',danger:true})
    if(!ok)return
    if(permanent){
      if(this.state.persistent)await destroyStory(id,story.revision)
      this.ephemeralStories.delete(id)
      this.update({library:{...this.library,stories:this.library.stories.filter(s=>s.id!==id)}})
      this.channel?.postMessage(true)
    }else await this.store([{...story,deleted:Date.now()}])
    if(id===this.story.id){
      const next=this.library.stories.filter(s=>!s.deleted).sort((a,b)=>b.updated-a.updated)[0]
      const loaded=next?await this.load(next.id):undefined
      this.select(loaded??createStory('未命名故事','',this.prefs,this.library.presets))
    }
  }
  async shelves(shelves:Shelf[]){
    this.update({library:{...this.library,shelves}})
    await this.localSetting('shelves',shelves)
    this.channel?.postMessage(true)
  }
  async removeShelf(shelf:Shelf){
    if(!await this.flush())return
    const items=await Promise.all(this.library.stories.filter(s=>s.shelf===shelf.id).map(s=>this.load(s.id)))
    const moved=await this.store(items.filter((s):s is Story=>!!s).map(s=>({...s,shelf:shelf.parent})))
    const active=moved.find(s=>s.id===this.story.id)
    if(active)this.update({story:active})
    await this.shelves(this.library.shelves.filter(s=>s.id!==shelf.id).map(s=>s.parent===shelf.id?{...s,parent:shelf.parent}:s))
  }
  presets(presets:Preset[]){
    this.update({library:{...this.library,presets}})
    void this.localSetting('presets',presets).then(()=>this.channel?.postMessage(true))
  }
  stop(){this.state.running?.controller.abort()}
  dismissReader(){
    this.state.reader?.controller?.abort()
    if(this.state.reader)this.update({reader:undefined})
  }
  async readerComment(){
    if(this.busy||this.state.reader?.controller||!this.requestConnection())return
    if(!this.text.trim()){this.notify('先写几句正文再请读者点评');return}
    const controller=new AbortController()
    const input:ContextInput={action:{kind:'comment',instruction:this.prefs.readerPrompt},text:this.text,step:storyStep(this.doc),settings:this.settings}
    this.update({reader:{text:'',controller}})
    try{
      const result=await write(input,this.endpoint,{...this.prefs,logprobs:0},controller.signal,
        text=>{if(!controller.signal.aborted)this.update({reader:{text,controller}})},()=>{})
      if(controller.signal.aborted)return
      this.update({reader:{text:result.text}})
      if(this.prefs.speakComment)this.speak?.(result.text,true)
    }catch(e){
      if(controller.signal.aborted)return
      this.update({reader:undefined})
      this.notify('点评生成失败。'+errorText(e),true)
    }
  }
  setScripts(items:UserScript[],global=false){
    if(!global){this.patch({scripts:items});return}
    this.update({globalScripts:items})
    void this.localSetting('scripts',items)
  }
  private updateScriptStorage(storage:Map<string,UserScript['storage']>){
    if(!storage.size)return
    const save=(items:UserScript[],global:boolean)=>{
      if(items.some(i=>storage.has(i.containerId)))this.setScripts(items.map(i=>storage.has(i.containerId)?{...i,storage:storage.get(i.containerId)!}:i),global)
    }
    save(this.state.globalScripts,true)
    save(this.story.scripts??[],false)
  }
  async previewContext(signal:AbortSignal){
    const text=this.text
    let input:ContextInput={settings:this.settings,text,step:storyStep(this.doc),action:{kind:'continue',from:text.length,to:text.length}}
    const items=this.enabledScripts
    if(items.length){
      const pipeline=new (await import('./scripts/runner')).ScriptPipeline()
      try{input=await pipeline.prepare(items,this.story,this.state.selection,input,this.endpoint,this.prefs,signal,true)}
      finally{pipeline.close()}
    }
    return previewRequest(input,this.endpoint,this.prefs)
  }
  async perform(action:Action,source=this.doc,preview=false):Promise<string|undefined>{
    if(this.busy||!this.requestConnection())return
    if(this.state.reader?.controller||(!preview&&this.prefs.clearReader))this.dismissReader()
    const controller=new AbortController()
    let running:Running={controller,action,partial:''}
    this.update({running})
    let settings=action.kind==='lore'&&this.prefs.loreModel
      ?switchModel(this.settings,this.prefs.loreModel,this.library.presets,'independent'):this.settings
    if(action.kind==='lore'&&this.prefs.lorePreset){
      const preset=presetsFor(settings.model,this.library.presets).find(p=>p.id===this.prefs.lorePreset)
      if(preset)settings={...settings,preset:preset.id,parameters:preset.parameters}
    }
    let input:ContextInput={action,settings,text:plain(source.runs),step:storyStep(source)}
    let pipeline:ScriptPipeline|undefined
    let plan:RequestPlan|undefined
    let probabilities:Probability[]=[]
    let answer='',err=''
    try{
      const items=this.enabledScripts
      if(items.length&&(action.kind==='continue'||action.kind==='inline')){
        pipeline=new (await import('./scripts/runner')).ScriptPipeline()
        input=await pipeline.prepare(items,this.story,this.state.selection,input,this.endpoint,this.prefs,controller.signal)
      }
      const result=await write(input,this.endpoint,this.prefs,controller.signal,text=>{
        running={...running,partial:text}
        if(!preview&&'from' in action && text){
          const c=change(source.runs,action.from,action.to,run(text,'ai'))
          running.preview={...source,runs:applyChange(source.runs,c)}
        }
        this.update({running})
      },p=>{
        plan=p
        const skipped=p.context.skippedBans
        const last=this.state.last?.plan
        if(skipped&&(last?.context.skippedBans!==skipped||last.body.model!==p.body.model))
          this.notify('当前接口只支持单个 Token，已暂时跳过 '+skipped+' 个多 Token 禁用词',true)
      })
      answer=result.text
      probabilities=result.probabilities
      if(pipeline){
        const after=await pipeline.finish(answer)
        if(after.text!==answer){probabilities=[];answer=after.text}
        this.updateScriptStorage(after.storage)
      }
    }catch(e){
      answer=answer||running.partial
      if(!controller.signal.aborted)err=errorText(e)
    }finally{pipeline?.close();this.update({running:undefined})}
    if(err)this.notify(err+(answer?'（已保留收到的文字）':''),true)
    else if(controller.signal.aborted)this.notify(answer?'已停止，已保留收到的文字':'已停止生成')
    if(!answer){
      if(plan)this.update({last:{plan,probabilities:[]}})
      return
    }
    if(!preview&&'from' in action){
      const doc=replace(source,action,run(answer,'ai'),{kind:'generation',label:action.kind==='inline'?'光标处续写':'AI 续写',operation:action,model:input.settings.model})
      this.patch({doc})
      if(plan)this.update({last:{plan,probabilities,node:doc.current}})
      const pos=action.from+answer.length
      if(this.prefs.alwaysScroll)requestAnimationFrame(()=>this.editor?.select(pos))
      if(this.prefs.autoSpeak)this.speak?.(answer,true)
      void this.flush()
      if(!err&&!controller.signal.aborted&&this.prefs.readerMode!=='off'&&Math.random()*100<this.prefs.readerChance)void this.readerComment()
    }else if(plan)this.update({last:{plan,probabilities,answer}})
    return answer
  }
  async continue(inline=false,selection=this.state.selection){
    if(this.busy)return
    const at=inline?selection.from:length(this.doc.runs)
    return this.perform({kind:inline?'inline':'continue',from:at,to:at})
  }
  async submit(input:string,mode:InputMode){
    if(this.busy||!this.requestConnection())return false
    const value=adventureInput(input,mode,this.text)
    if(value){
      const pos=this.text.length
      const lead=this.text&&!this.text.endsWith('\n')?'\n':''
      const suffix=mode==='story'||/[*，,]$/.test(input.trim())?'':'\n'
      this.setDoc(replace(this.doc,{from:pos,to:pos},run(lead+value+suffix,'user'),
        {kind:'input',label:mode==='do'?'行动':mode==='say'?'对话':mode==='story'?'正文输入':'写作指令'}))
      if(this.prefs.speakInput)this.speak?.(value,true)
    }
    await this.continue()
    return true
  }
  async retry(){
    const v=this.doc.nodes[this.doc.current]
    if(!v.operation||!v.parent||this.busy)return
    const source=jump(this.doc,v.parent)
    const operation=v.operation
    if(!['continue','inline','instruct'].includes(operation.kind)){
      this.show('tool',{key:operation.kind,range:{from:operation.from,to:operation.from+length(v.changes[0].after)},text:operation.instruction})
      return
    }
    return this.perform(operation,source)
  }
  applyTool(action:Operation,text:string){
    const doc=replace(this.doc,action,run(text,'ai'),{kind:'generation',label:'写作工具',model:this.settings.model,operation:action})
    this.setDoc(doc)
    if(this.state.last?.answer===text)this.update({last:{...this.state.last,node:doc.current}})
    this.close()
    requestAnimationFrame(()=>this.editor?.select(action.from,action.from+text.length))
  }
  async importBackup(items:{stories:Story[];shelves:Shelf[];presets:Preset[];scripts?:UserScript[];warnings:string[]}){
    if(this.busy||!await this.flush())return
    await this.add(items.stories)
    await this.shelves([...this.library.shelves,...items.shelves])
    this.presets([...this.library.presets,...items.presets])
    if(items.scripts?.length)this.setScripts([...this.state.globalScripts,...items.scripts],true)
    this.notify('已导入 '+items.stories.length+' 篇故事'+(items.warnings.length?'，'+items.warnings.join('，').slice(0,140):''),!!items.warnings.length)
  }
  async importStories(files:File[]){
    if(this.busy||!files.length||this.state.reading)return
    const controller=new AbortController()
    for(const file of files){
      try{
        this.update({reading:{name:file.name,controller}})
        const result=await fileJob({type:'open',file},controller.signal)
        this.update({reading:undefined})
        if(result.type==='backup'){await this.importBackup(result.data);continue}
        const imported=result.data
        if(imported.placeholders.length&&files.length===1){
          this.show('placeholders',{imported})
          return
        }
        await this.add([imported.story])
        this.notify(imported.warning??'已导入 '+imported.story.title,!!imported.warning)
      }catch(e){
        this.update({reading:undefined})
        if(controller.signal.aborted){this.notify('已取消导入');return}
        this.notify(file.name+' 导入失败。'+errorText(e),true)
      }
    }
  }
}
