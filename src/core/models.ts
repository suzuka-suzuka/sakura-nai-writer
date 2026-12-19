import type { Direction, Endpoint, ModelSettings, ModelSwitchStrategy, Palette, Preferences, Preset, Sampler, Sampling } from './types'
import { asArray, asNumber, isRecord } from './utils'
import { ERATO, EUTERPE, GLM, KAYRA, legacy, modern, OFFICIAL, SIGURD, vocabulary, XIALONG } from './modelInfo'
import { moduleChoices } from './modules'

export * from './modelInfo'
export const maxContext = (model: string) => modern(model) ? 36864 : legacy(model)?2048:8192
export const defaultContext = (model: string) => modern(model) ? 28672 : maxContext(model)
export function protocolFor(model: string, protocol: Endpoint['protocol']) {
  return protocol==='auto' ? (modern(model) ? 'completions' : 'native') : protocol
}
export const outputLimit = (model:string,endpoint:Endpoint) =>
  endpoint.provider==='official'&&protocolFor(model,endpoint.protocol)==='native'?500:2048
export function inputLimit(s: Direction, endpoint: Endpoint) {
  const requested = s.contextSize || defaultContext(s.model)
  if(modern(s.model)){
    const tierLimit=endpoint.tier===1?8192:endpoint.tier===2?12288:maxContext(s.model)
    return Math.min(requested,tierLimit)
  }
  const tierLimit=endpoint.tier===1?(legacy(s.model)?1024:4096):maxContext(s.model)
  return Math.min(requested,maxContext(s.model),tierLimit,endpoint.quota||Infinity)
}
export function rolloverSize(s:Direction,endpoint:Endpoint){
  return modern(s.model)&&!s.contextSize&&endpoint.provider==='official'&&(endpoint.tier===3||endpoint.tier===undefined)?8192:0
}
export const samplerCodes: Record<Sampler,number> = {
  temperature:0, top_k:1, top_p:2, tfs:3, top_a:4, typical_p:5, cfg:6, mirostat:8, math1:9, min_p:10,
}
export const samplerLabels: Record<Sampler,string> = {
  temperature:'随机性', top_k:'Top K', top_p:'Top P', tfs:'Tail Free', top_a:'Top A', typical_p:'Typical P', cfg:'CFG 引导',
  mirostat:'Mirostat', math1:'统一采样', min_p:'Min P',
}
export const availableSamplers = (model: string) => (Object.keys(samplerCodes) as Sampler[]).filter(id=>
  modern(model) ? ['temperature','top_k','top_p','min_p'].includes(id)
  : legacy(model) ? ['temperature','top_k','top_p','top_a','typical_p','tfs'].includes(id)
  : vocabulary(model)==='llama' ? id!=='cfg' : id!=='math1' && id!=='min_p')
const parameters: Sampling = {
  temperature:1, max_length:60, min_length:1, top_k:0, top_p:1, top_a:1, typical_p:1, min_p:0, tail_free_sampling:1,
  repetition_penalty:1, repetition_penalty_range:2048, repetition_penalty_slope:0, repetition_penalty_frequency:0,
  repetition_penalty_presence:0, repetition_penalty_default_whitelist:false, phrase_rep_pen:'off',
  cfg_scale:1, cfg_uc:'', mirostat_tau:0, mirostat_lr:1, math1_temp:1, math1_quad:0,
  math1_quad_entropy_scale:0, math2_cubic:0, order:[],
}
export const numericRanges = {
  max_length:[1,2048,1], min_length:[1,2048,1], temperature:[0.1,5,0.01], top_k:[0,1000,1], top_p:[0,1,0.001],
  typical_p:[0,1,0.001], top_a:[0,1,0.001], min_p:[0,1,0.001], tail_free_sampling:[0,1,0.001],
  repetition_penalty:[1,8,0.005], repetition_penalty_range:[0,8192,1], repetition_penalty_slope:[0,10,0.01],
  repetition_penalty_frequency:[-2,2,0.0005], repetition_penalty_presence:[-2,2,0.0005],
  cfg_scale:[0,10,0.1], mirostat_tau:[0,10,0.1], mirostat_lr:[0,1,0.01], math1_temp:[-2,2,0.005],
  math1_quad:[-2,2,0.0005], math1_quad_entropy_scale:[-2,2,0.005], math2_cubic:[-2,2,0.005],
} satisfies Partial<Record<keyof Sampling,number[]>>
export type NumericParam = keyof typeof numericRanges
export const samplerParam:Record<Sampler,NumericParam[]>={
  temperature:['temperature'],top_k:['top_k'],top_p:['top_p'],typical_p:['typical_p'],top_a:['top_a'],min_p:['min_p'],
  tfs:['tail_free_sampling'],cfg:['cfg_scale'],mirostat:['mirostat_tau','mirostat_lr'],math1:['math1_temp','math1_quad','math1_quad_entropy_scale'],
}
function ordered(enabled: Sampler[]) {
  const rest = (Object.keys(samplerCodes) as Sampler[]).filter(id=>!enabled.includes(id))
  return [...enabled,...rest].map(id=>({id, enabled: enabled.includes(id)}))
}
function preset(model:string,id:string,name:string,enabled:Sampler[],values:Partial<Sampling>,description:string): Preset {
  return {model,id:'default-'+id,name,description,parameters:{...parameters,...values,order:ordered(enabled)}}
}
const rep = (repetition_penalty:number,repetition_penalty_range:number,repetition_penalty_slope:number,
  phrase_rep_pen:Sampling['phrase_rep_pen'],repetition_penalty_default_whitelist=true) => ({
  repetition_penalty, repetition_penalty_range, repetition_penalty_slope, phrase_rep_pen, repetition_penalty_default_whitelist,
})
export const builtins = [
  preset(GLM,'glm','Default',['temperature','top_k','top_p'],{top_k:40,top_p:.95},'GLM 标准采样'),
  preset(XIALONG,'xialong','Default',['temperature','top_k','top_p'],{temperature:.85,top_k:250,top_p:.95},'夏龙标准采样'),
  ...[EUTERPE,SIGURD].map(model=>preset(model,'classic-'+model,'经典续写',['top_p','temperature'],{
    temperature:.9,top_p:.9,top_a:0,...rep(2.25,1024,.15,'off',false),
  },'本地兼容预设，适合旧版模型的短上下文')),
  preset(ERATO,'erato-dragonfruit','Dragonfruit',['temperature','typical_p','math1','min_p','mirostat','top_a'],{
    temperature:1.37,top_a:.1,typical_p:.875,tail_free_sampling:.87,...rep(3.25,6000,3.25,'off',false),
    mirostat_tau:4,mirostat_lr:.2,math1_temp:.9,math1_quad:.07,math1_quad_entropy_scale:-.05,min_p:.035,
  },'多级采样，兼顾稳定和变化'),
  preset(ERATO,'erato-goldenarrow','Golden Arrow',['math1','top_p'],{
    top_p:.995,top_a:0, ...rep(1.5,2240,1,'light'),math1_temp:.5,math1_quad:.19,math1_quad_entropy_scale:-.08,
  },'温和的重复惩罚'),
  preset(ERATO,'erato-wilder','Wilder',['math1','min_p'],{
    top_k:300,top_p:.98,top_a:.004,typical_p:.96,tail_free_sampling:.96,...rep(1.4,2240,.64,'medium'),
    math1_temp:0,math1_quad:.19,math1_quad_entropy_scale:-.095,min_p:.01,
  },'较多意外变化'),
  preset(ERATO,'erato-zanyscribe','Zany Scribe',['math1','top_p'],{
    top_p:.98,tail_free_sampling:.99,...rep(1,3024,1.1,'medium'),repetition_penalty_presence:.25,mirostat_tau:1,
    math1_temp:-.275,math1_quad:.35,math1_quad_entropy_scale:-.2,min_p:.08,
  },'风格多变，适合尝试新情节'),
  preset(ERATO,'erato-shousetsuka','小説家',['math1','min_p'],{
    top_k:50,top_p:.85,tail_free_sampling:.895,...rep(1.63,1024,3.33,'medium',false),
    repetition_penalty_frequency:.0035,math1_temp:.3,math1_quad:.0645,math1_quad_entropy_scale:.05,min_p:.05,
  },'日文小说'),
  preset(KAYRA,'carefree','Carefree',['top_p','tfs','temperature','top_a','top_k'],{
    temperature:1.35,top_k:15,top_p:.85,top_a:.1,tail_free_sampling:.915,...rep(2.8,2048,.02,'aggressive'),
    repetition_penalty_frequency:.02,
  },'通用续写，抑制重复短语'),
  preset(KAYRA,'stelenes','Stelenes',['tfs','temperature','typical_p'],{
    temperature:2.5,typical_p:.969,tail_free_sampling:.941,...rep(1,1024,0,'medium'),
  },'高随机性与新颖表达'),
  preset(KAYRA,'freshcoffeek','Fresh Coffee',['cfg','temperature','top_k','top_p','tfs'],{
    top_k:25,tail_free_sampling:.925,...rep(1.9,768,1,'off',false),repetition_penalty_frequency:.0025,repetition_penalty_presence:.001,
  },'低随机性与短程重复控制'),
  preset(KAYRA,'asper','Asper',['typical_p','temperature','top_k','tfs'],{
    temperature:1.16,top_k:175,top_p:.998,top_a:.004,typical_p:.96,tail_free_sampling:.994,...rep(1.68,2240,1.5,'medium'),
    repetition_penalty_presence:.005,
  },'典型采样优先'),
  preset(KAYRA,'writersdaemon',"Writer's Daemon",['mirostat','temperature','typical_p','tfs','top_p','top_a'],{
    temperature:1.5,top_k:70,top_p:.95,top_a:.02,typical_p:.95,tail_free_sampling:.95,...rep(1.625,2016,0,'very_aggressive'),
    mirostat_tau:5,mirostat_lr:.25,
  },'强力减少重复短语'),
]
export const sharesPresets = (model:string) => model===GLM||model===XIALONG
export const compatiblePersonalPreset = (model:string,p:Preset) =>
  model===p.model || (sharesPresets(model)&&sharesPresets(p.model))
export function presetsFor(model:string, user:Preset[]=[]) {
  const list = builtins.filter(p=>p.model===model)
  if (!list.length) list.push({...defaultPreset(modern(model)?GLM:legacy(model)?EUTERPE:vocabulary(model)==='llama'?ERATO:KAYRA),model,id:'custom-default'})
  return [...list,...user.filter(p=>compatiblePersonalPreset(model,p))]
}
export function defaultPreset(model:string,id?:string,user:Preset[]=[]):Preset {
  const list = presetsFor(model,user)
  return list.find(p=>p.id===id) ?? list[0]
}
function profile(s:Direction):ModelSettings {
  const {parameters,preset,basePreset,system,prefill,prefix,contextSize,dynamicPenaltyRange}=s
  return {parameters,preset,basePreset,system,prefill,prefix,contextSize,dynamicPenaltyRange}
}
// A visit with carried values shouldn't replace an existing model profile.
// Record deliberate edits in that profile, leaving other inherited values temporary.
export function editDirection(s:Direction,patch:Partial<Direction>):Direction {
  const next={...s,...patch}
  if(patch.preset)delete next.basePreset
  const saved=s.modelPresets[s.model]
  if(!saved)return next
  const updated={...saved}
  for(const key of ['system','prefill','prefix'] as const)if(next[key]!==s[key])updated[key]=next[key]
  if(next.contextSize!==s.contextSize)updated.contextSize=next.contextSize
  if(next.dynamicPenaltyRange!==s.dynamicPenaltyRange)updated.dynamicPenaltyRange=next.dynamicPenaltyRange
  if(patch.preset){
    updated.parameters=next.parameters
    updated.preset=patch.preset
    delete updated.basePreset
  }else if(next.parameters!==s.parameters){
    const changes=(Object.keys(next.parameters) as (keyof Sampling)[]).filter(k=>next.parameters[k]!==s.parameters[k])
    updated.parameters={...saved.parameters,...Object.fromEntries(changes.map(k=>[k,next.parameters[k]]))}
    updated.parameters.min_length=Math.min(updated.parameters.min_length,updated.parameters.max_length)
    updated.basePreset=saved.preset||saved.basePreset
    updated.preset=''
  }
  next.modelPresets={...s.modelPresets,[s.model]:updated}
  return next
}
function carrySampling(from:Direction,to:Direction){
  const p=from.parameters,q=to.parameters
  const allowed=availableSamplers(to.model)
  const common=availableSamplers(from.model).filter(id=>allowed.includes(id))
  for(const id of common)for(const key of samplerParam[id])q[key]=p[key]
  if(common.includes('cfg'))q.cfg_uc=p.cfg_uc
  if(common.includes('math1'))q.math2_cubic=p.math2_cubic
  const source=p.order.filter(o=>common.includes(o.id))
  let index=0
  // Keep slots unique and leave target-only samplers in their original positions.
  q.order=q.order.map(o=>common.includes(o.id)?{...source[index++]}:o)
  q.repetition_penalty_frequency=p.repetition_penalty_frequency
  q.repetition_penalty_presence=p.repetition_penalty_presence
  if(!modern(from.model)&&!modern(to.model)){
    q.repetition_penalty=p.repetition_penalty
    q.repetition_penalty_range=p.repetition_penalty_range
    q.repetition_penalty_slope=p.repetition_penalty_slope
    q.repetition_penalty_default_whitelist=p.repetition_penalty_default_whitelist
    q.phrase_rep_pen=p.phrase_rep_pen
    to.dynamicPenaltyRange=from.dynamicPenaltyRange
    if(moduleChoices(to.model).some(([id])=>id===from.prefix))to.prefix=from.prefix
  }
}
export function switchModel(s:Direction,model:string,user:Preset[]=[],strategy:ModelSwitchStrategy='smart'):Direction {
  if(model===s.model)return s
  const initial=defaultPreset(model,undefined,user)
  const last=Object.hasOwn(s.modelPresets,model)?s.modelPresets[model]:undefined
  const modelPresets={...s.modelPresets,[s.model]:s.modelPresets[s.model]??profile(s)}
  delete modelPresets[model]
  const target:Direction={...s,model,modelPresets,contextSize:last?.contextSize??0,prefix:last?.prefix??'vanilla',
    system:last?.system??'',prefill:last?.prefill??'',dynamicPenaltyRange:last?.dynamicPenaltyRange??false,
    parameters:structuredClone(last?.parameters??initial.parameters),preset:last?.preset??initial.id,basePreset:last?.basePreset}
  if(strategy==='independent')return target

  // Keep requested limits intact. Only the UI and the request use the effective
  // limits, so visiting a smaller model or changing providers is reversible.
  const next={...target,system:s.system,prefill:s.prefill,contextSize:s.contextSize,
    parameters:{...target.parameters,max_length:s.parameters.max_length,min_length:s.parameters.min_length}}
  const shared=strategy==='keep'&&sharesPresets(model)&&sharesPresets(s.model)&&
    user.some(p=>p.id===(s.preset||s.basePreset)&&compatiblePersonalPreset(model,p))
  if(shared){
    next.parameters=structuredClone(s.parameters)
    next.preset=s.preset
    next.basePreset=s.basePreset
  }else if(strategy==='keep')carrySampling(s,next)
  const samplingChanged=JSON.stringify(next.parameters)!==JSON.stringify(target.parameters)
  if(samplingChanged&&!shared){
    next.basePreset=target.preset||target.basePreset
    next.preset=''
  }
  if((last||strategy==='keep')&&(samplingChanged||next.preset!==target.preset||next.basePreset!==target.basePreset||
    next.system!==target.system||next.prefill!==target.prefill||next.contextSize!==target.contextSize||
    next.prefix!==target.prefix||next.dynamicPenaltyRange!==target.dynamicPenaltyRange)){
    modelPresets[model]=profile(target)
  }
  return next
}
export function parseParameters(input: unknown,base:Sampling):Sampling {
  const p=structuredClone(base)
  if (!isRecord(input)) return p
  for(const key of Object.keys(numericRanges) as NumericParam[]){
    const [min,max,step]=numericRanges[key]
    const v=asNumber(input[key],p[key],min,max)
    p[key]=step===1?Math.round(v):v
  }
  p.min_length=Math.min(p.min_length,p.max_length)
  if(typeof input.cfg_uc==='string') p.cfg_uc=input.cfg_uc
  if(typeof input.repetition_penalty_default_whitelist==='boolean') p.repetition_penalty_default_whitelist=input.repetition_penalty_default_whitelist
  if(['off','very_light','light','medium','aggressive','very_aggressive'].includes(String(input.phrase_rep_pen))) p.phrase_rep_pen=input.phrase_rep_pen as Sampling['phrase_rep_pen']
  if(Array.isArray(input.order)){
    const order:Sampling['order']=[]
    for (const item of asArray(input.order)){
      const id=typeof item==='number'?Object.entries(samplerCodes).find(([,code])=>code===item)?.[0]:isRecord(item)?item.id:item
      if(typeof id==='string'&&Object.hasOwn(samplerCodes,id)&&!order.some(s=>s.id===id))
        order.push({id:id as Sampler,enabled:!isRecord(item)||item.enabled!==false})
    }
    if(order.length) p.order=[...order,...ordered([]).filter(s=>!order.some(item=>item.id===s.id))]
  }
  return p
}
export const palettes: Record<Exclude<Preferences['theme'],'custom'>,Palette> = {
  midnight:{canvas:'#1a1b2b',panel:'#141524',inset:'#0f101d',accent:'#f3b6c7',text:'#efedf6',prompt:'#f4e6cf',ai:'#f4f2fb',user:'#a7cefc',edit:'#f5a8bb'},
  ink:{canvas:'#181a1f',panel:'#101216',inset:'#090b0e',accent:'#e7ce94',text:'#eeeae3',prompt:'#eee1c5',ai:'#eeeae3',user:'#a1cce6',edit:'#e9acb0'},
  paper:{canvas:'#fbf8f3',panel:'#f2eee8',inset:'#fffefa',accent:'#95405f',text:'#342f35',prompt:'#493931',ai:'#302c34',user:'#225e84',edit:'#994366'},
}
export const preferences: Preferences = {
  theme:'midnight', palette:palettes.midnight,font:'serif',customFont:'',fontSize:18,lineHeight:1.95,paragraphGap:.7,width:840,indent:false,
  colorOrigins:true,speech:'none',showCover:true,showInput:false,typewriter:false,spellcheck:false,swapMenu:false,swipePanels:true,paragraphTools:true,
  compact:false,sort:'updated',favoritesFirst:false,model:GLM,modelSwitchStrategy:'smart',defaultPreset:'',defaultModule:'vanilla',loreModel:'',lorePreset:'',legacyLore:false,
  stream:true,sentenceEnd:false,trim:false,stopOnNewline:false,alwaysScroll:true,logprobs:0,inlineProbabilities:false,
  voice:'',voiceSource:'local',voiceSeed:'Aini',voiceFavorites:[],voiceSpeed:1,voicePitch:1,autoSpeak:false,speakInput:false,speakComment:false,
  readerMode:'off',readerChance:0,readerAvatar:'flower',readerPrompt:'',clearReader:true,hotkeys:{},
}
export const defaultEndpoint: Endpoint = {provider:'official',url:OFFICIAL,protocol:'auto',nativeEncoding:'tokens',remember:false,key:''}
export const customEndpoint: Endpoint = {...defaultEndpoint,provider:'custom',url:'',nativeEncoding:'text'}
