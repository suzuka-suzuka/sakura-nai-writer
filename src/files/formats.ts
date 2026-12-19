import type { BanGroup, Bias, Category, Direction, Ephemeral, Lorebook, LoreEntry, Placement, Preset, Story } from '../core/types'
import { nativeRules, parseConditions, remapReferences } from '../core/conditions'
import { asArray, asNumber, asString, isRecord, uid, unique } from '../core/utils'
import { createDoc, plain } from '../core/manuscript'
import { createStory, direction, loreEntry, newCategory, placement } from '../core/story'
import { defaultPreset, parseParameters, preferences, validModel, vocabulary } from '../core/models'
import { coverUrl } from '../core/examples'
import { packDocument, readLegacy, unpackDocument } from './document'
import { exportScripts, parseScript } from '../scripts/model'

const object=(data:unknown)=>isRecord(data)?data:{}
const strings=(data:unknown)=>asArray(data).filter((s):s is string=>typeof s==='string')
const recordList=(data:unknown)=>asArray(data).filter(isRecord)
const selected=<T extends string>(data:unknown,allowed:readonly T[],otherwise:T)=>allowed.includes(data as T)?data as T:otherwise
const identifier=(value:unknown)=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value)&&!Object.hasOwn(Object.prototype,value)?value:uid()
export function parsePlacement(raw:unknown,fallback:Placement=placement()):Placement {
  const v=object(raw)
  return {
    prefix:asString(v.prefix,fallback.prefix),suffix:asString(v.suffix,fallback.suffix),
    tokenBudget:asNumber(v.tokenBudget,fallback.tokenBudget,0,1e6),
    reservedTokens:asNumber(v.reservedTokens,fallback.reservedTokens,0,1e6),
    budgetPriority:asNumber(v.budgetPriority,fallback.budgetPriority,-1e6,1e6),
    insertionPosition:Math.trunc(asNumber(v.insertionPosition,fallback.insertionPosition,-1e6,1e6)),
    insertionType:selected(v.insertionType,['newline','sentence','token'],fallback.insertionType),
    maximumTrimType:selected(v.maximumTrimType,['newline','sentence','token'],fallback.maximumTrimType),
    trimDirection:selected(v.trimDirection,['trimBottom','trimTop','doNotTrim'],fallback.trimDirection),
  }
}
function parsePhrase(raw:unknown):string {
  if(typeof raw==='string')return raw
  const v=object(raw)
  if(isRecord(v.sequence))return parsePhrase(v.sequence)
  const value=asString(v.sequence)
  if(v.type===0&&value)return '{'+value+'}'
  if(typeof v.type==='number'&&v.type!==2){
    const ids=asArray(v.sequences)[0]
    return Array.isArray(ids)?'['+ids.join(',')+']':value?'['+value.replace(/[[\]]/g,'')+']':''
  }
  return value
}
const encodePhrase=(text:string,model:string)=>{
  const tokenType={glm:9,llama:8,nerd:7,clio:6,genji:4,pile:3,gpt2:1}[vocabulary(model)]
  if(text.startsWith('{')&&text.endsWith('}'))return {type:0,sequence:text.slice(1,-1)}
  if(/^\[[\d\s,]+\]$/.test(text))return {type:tokenType,sequence:text.slice(1,-1),sequences:[text.slice(1,-1).split(/[,\s]+/).map(Number)]}
  return {type:2,sequence:text}
}
export function parseBias(raw:unknown):Bias[]{
  const records=recordList(isRecord(raw)?raw.phraseBiasGroups??raw.biasGroups??[raw]:raw)
  return records.map(v=>({
    id:identifier(v.id),enabled:v.enabled!==false,bias:asNumber(v.bias,0,-100,100),
    phrases:unique(asArray(v.phrases).map(parsePhrase)),ensureSequenceFinish:(v.ensureSequenceFinish??v.ensure_sequence_finish)===true,
    generateOnce:(v.generateOnce??v.generate_once)!==false,whenInactive:v.whenInactive===true,
  }))
}
export const exportBias=(bias:Bias[],model:string)=>bias.map(b=>({...b,phrases:b.phrases.map(p=>encodePhrase(p,model))}))
export function parseBadWords(raw:unknown):BanGroup[]{
  const data=object(raw)
  if(Array.isArray(data.bannedSequenceGroups)){
    return recordList(data.bannedSequenceGroups).map(g=>({
      id:identifier(g.id),enabled:g.enabled!==false,phrases:unique(asArray(g.sequences).map(parsePhrase)),
    }))
  }
  const ids=asArray(data.bad_words_ids)
  if(!ids.length)return []
  const phrases=ids.map(list=>{
    if(!Array.isArray(list)||!list.length||list.some(n=>!Number.isSafeInteger(n)||n<0))throw new Error('禁用词文件中含无效的 Token ID')
    return '['+list.join(',')+']'
  })
  return [{id:uid(),enabled:true,phrases:unique(phrases)}]
}
export function exportBadWords(s:Direction){
  const groups=[{enabled:s.banEnabled!==false,phrases:s.ban},...(s.banGroups??[])]
  return {bannedSequenceGroups:groups.map(({phrases,...g})=>({...g,sequences:phrases.map(v=>encodePhrase(v,s.model))}))}
}
function triggerKeys(v:Record<string,unknown>) {
  const local=object(v.sakuraTrigger)
  const source=local.keys??v.keys??v.key
  const keys=typeof source==='string'?source.split(',').map(s=>s.trim()):strings(source)
  return {keys:unique(keys),forceActivation:(local.forceActivation??v.forceActivation??v.constant)===true}
}
export function parseLorebook(raw:unknown):Lorebook {
  const file=object(raw)
  const data=object(file.lorebook??file)
  const source=data.entries??(Array.isArray(raw)?raw:undefined)
  if(!Array.isArray(source)&&!isRecord(source))throw new Error('请导入包含 entries 的设定集')
  const categories:Category[]=recordList(data.categories).map(c=>{
    const base=newCategory(asString(c.name,'未命名分类'))
    return {...base,id:identifier(c.id),enabled:c.enabled!==false,header:asString(c.header??object(c.settings).entryHeader),
      subcontext:(c.subcontext??c.createSubcontext)===true,bias:parseBias(c.bias??c.categoryBiasGroups),
      useCategoryDefaults:c.useCategoryDefaults===true,defaultPlacement:parsePlacement(object(c.categoryDefaults).contextConfig??c.defaultPlacement),
      contextConfig:parsePlacement(c.contextConfig??object(c.subcontextSettings).contextConfig)}
  })
  const entries:LoreEntry[]=recordList(Array.isArray(source)?source:Object.values(source)).map(v=>{
    const {keys,forceActivation}=triggerKeys(v)
    const base=loreEntry(asString(v.displayName??v.comment??v.name??keys[0]),asString(v.text??v.content??v.entry),keys)
    return {...base,id:identifier(v.id),enabled:v.enabled!==false&&v.disable!==true,forceActivation,
      keyRelative:v.keyRelative===true,nonStoryActivatable:v.nonStoryActivatable===true,category:asString(v.category),
      searchRange:asNumber(v.searchRange,1000,0,10000),contextConfig:parsePlacement(v.contextConfig),
      loreBiasGroups:parseBias(v.loreBiasGroups),lastUpdatedAt:asNumber(v.lastUpdatedAt,Date.now(),0,9e15),
      conditions:parseConditions(v.conditions??v.advancedConditions),requireConditions:v.requireConditions===true,
      matchAll:v.matchAll===true,notes:asString(v.notes),hidden:v.hidden===true}
  })
  return {entries,categories}
}
export function mergeBooks(before:Lorebook,addition:Lorebook):Lorebook {
  const extra=structuredClone(addition)
  const ids=new Map<string,string>()
  for(const item of [...extra.categories,...extra.entries])ids.set(item.id,uid())
  for(const c of extra.categories)c.id=ids.get(c.id)!
  for(const entry of extra.entries){
    entry.id=ids.get(entry.id)!
    entry.category=ids.get(entry.category)??''
    for(const condition of entry.conditions)remapReferences(condition,ids)
  }
  return {entries:before.entries.concat(extra.entries),categories:before.categories.concat(extra.categories)}
}
export function exportLorebook(book:Lorebook,model:string){
  return {lorebookVersion:6,settings:{orderByKeyLocations:false},order:[...book.categories.map(c=>c.id),...book.entries.filter(e=>!e.category).map(e=>e.id)],
    entries:book.entries.map(e=>({...e,...nativeRules(e),loreBiasGroups:exportBias(e.loreBiasGroups,model)})),
    categories:book.categories.map(c=>({...c,createSubcontext:c.subcontext,settings:{entryHeader:c.header},
      order:book.entries.filter(e=>e.category===c.id).map(e=>e.id),subcontextSettings:{text:'',contextConfig:c.contextConfig},
      categoryDefaults:{...loreEntry(),contextConfig:c.defaultPlacement??placement()},useCategoryDefaults:!!c.useCategoryDefaults,categoryBiasGroups:exportBias(c.bias,model)}))}
}
export function parsePreset(raw:unknown,model:string,name='导入预设'):Preset{
  if(!isRecord(raw))throw new Error('配置预设格式无效')
  const target=validModel(asString(raw.model))?String(raw.model):model
  const parameters=object(raw.parameters??raw)
  if(!('temperature' in parameters||'order' in parameters||'top_p' in parameters))throw new Error('找不到生成参数')
  return {id:uid(),name:asString(raw.name,name),description:asString(raw.description),model:target,
    parameters:parseParameters(parameters,defaultPreset(target).parameters)}
}
export const exportPreset=(p:Preset)=>({...p,presetVersion:3,remoteId:'',parameters:{...p.parameters,textGenerationSettingsVersion:8}})
function readDirection(raw:unknown):Direction{
  const data=object(raw), saved=object(data.settings), extra=object(data.sakura)
  const model=validModel(asString(saved.model))?String(saved.model):preferences.model
  const s=direction({...preferences,model})
  const [memory={},note={}]=recordList(data.context)
  const messages=object(data.messageSettings)
  const attrs=object(data.attg)
  s.memory=asString(memory.text)
  s.note=asString(note.text)
  s.system=asString(object(messages.systemPrompts)[model]??messages.systemPrompt)
  s.prefill=asString(object(messages.prefills)[model]??messages.prefill)
  s.author=asString(extra.author)
  s.work=asString(extra.work)
  s.genre=asString(extra.genre,strings(attrs.genre).join(', '))
  s.tags=asString(extra.tags,strings(attrs.tags).join(', '))
  s.contextSize=asNumber(extra.contextSize,0,0,36864)
  s.mode=saved.mode===1||saved.mode==='adventure'?'adventure':'story'
  s.preset=asString(saved.preset,s.preset)
  if(!s.preset&&typeof extra.basePreset==='string')s.basePreset=extra.basePreset
  s.prefix=asString(saved.prefix,'vanilla')
  s.parameters=parseParameters(saved.parameters,s.parameters)
  const stored=object(extra.modelPresets),systems=object(messages.systemPrompts),prefills=object(messages.prefills)
  const modelIds=new Set([...Object.keys(stored),...Object.keys(systems),...Object.keys(prefills)])
  for(const name of modelIds){
    if(!validModel(name)||name===model&&!Object.hasOwn(stored,name))continue
    const record=object(stored[name])
    const initial=defaultPreset(name)
    s.modelPresets[name]={
      preset:asString(record.preset,initial.id),basePreset:asString(record.basePreset)||undefined,
      parameters:parseParameters(record.parameters,initial.parameters),
      system:name===model?asString(record.system):typeof systems[name]==='string'?systems[name]:undefined,
      prefill:name===model?asString(record.prefill):typeof prefills[name]==='string'?prefills[name]:undefined,
      prefix:typeof record.prefix==='string'?record.prefix:undefined,
      contextSize:typeof record.contextSize==='number'?asNumber(record.contextSize,0,0,36864):undefined,
      dynamicPenaltyRange:typeof record.dynamicPenaltyRange==='boolean'?record.dynamicPenaltyRange:undefined,
    }
  }
  s.placement={story:parsePlacement(data.storyContextConfig,s.placement.story),memory:parsePlacement(memory.contextConfig,s.placement.memory),
    note:parsePlacement(note.contextConfig,s.placement.note)}
  if(isRecord(data.lorebook)&&data.lorebook.entries)s.lorebook=parseLorebook(data.lorebook)
  s.banBrackets=saved.banBrackets!==false
  s.defaultBias=saved.defaultBias===true
  s.dynamicPenaltyRange=saved.dynamicPenaltyRange===true
  s.preamble=extra.preamble===true
  s.bias=parseBias(data.phraseBiasGroups)
  const [initial,...rest]=parseBadWords(data)
  s.ban=initial?.phrases??[]
  if(initial&&!initial.enabled)s.banEnabled=false
  if(rest.length)s.banGroups=rest
  const sequences=asArray(data.eosSequences)
  s.stop=unique(sequences.filter(v=>object(v).enabled!==false).map(parsePhrase))
  const disabled=unique([...strings(extra.disabledStops),...sequences.filter(v=>object(v).enabled===false).map(parsePhrase)])
  if(disabled.length)s.disabledStops=disabled
  s.ephemeral=recordList(data.ephemeralContext).map((v):Ephemeral=>({
    id:identifier(v.id),text:asString(v.text),repeat:v.repeat===true,reverse:v.reverse===true,delay:asNumber(v.delay,0,-1e6,1e6),
    startingStep:asNumber(v.startingStep,0,0,1e6),duration:asNumber(v.duration,1,0,1e6),contextConfig:parsePlacement(v.contextConfig),
  }))
  return s
}
function encodeDirection(s:Direction){
  const systemPrompts:Record<string,string>={[s.model]:s.system},prefills:Record<string,string>={[s.model]:s.prefill}
  const modelPresets:Direction['modelPresets']={}
  for(const [name,{system,prefill,...config}] of Object.entries(s.modelPresets)){
    if(system!==undefined&&name!==s.model)systemPrompts[name]=system
    if(prefill!==undefined&&name!==s.model)prefills[name]=prefill
    // Keep the active model's independent prompts in our extension. Its
    // currently displayed prompts already occupy the native message fields.
    modelPresets[name]=name===s.model?{...config,system,prefill}:config
  }
  return {
    settings:{parameters:{...s.parameters,textGenerationSettingsVersion:8},model:s.model,mode:s.mode==='story'?0:1,prefix:s.prefix,preset:s.preset,
      banBrackets:s.banBrackets,defaultBias:s.defaultBias,trimResponses:false,dynamicPenaltyRange:s.dynamicPenaltyRange,prefixMode:0},
    context:[{text:s.memory,contextConfig:s.placement.memory},{text:s.note,contextConfig:s.placement.note}],
    ephemeralContext:s.ephemeral,storyContextConfig:s.placement.story,lorebook:exportLorebook(s.lorebook,s.model),
    phraseBiasGroups:exportBias(s.bias,s.model),...exportBadWords(s),
    // Native clients discard the enabled flag on stop sequences. Only write
    // active ones there, keeping dormant entries in our local extension.
    eosSequences:s.stop.map(v=>({sequence:encodePhrase(v,s.model),enabled:true})),
    messageSettings:{systemPrompts,prefills},
    attg:{tags:s.tags.split(/[,，]/).map(s=>s.trim()).filter(Boolean),genre:s.genre.split(/[,，]/).map(s=>s.trim()).filter(Boolean)},
    sakura:{author:s.author,work:s.work,tags:s.tags,genre:s.genre,contextSize:s.contextSize,modelPresets,basePreset:s.basePreset,
      disabledStops:s.disabledStops,preamble:s.preamble},
  }
}
export function storyFile(story:Story) {
  const s=story.settings
  return {storyContainerVersion:1,
    metadata:{storyMetadataVersion:1,id:story.id,title:story.title,description:story.description,textPreview:plain(story.doc.runs).slice(0,250),
      isTA:s.mode==='adventure',favorite:story.favorite,tags:[],createdAt:story.created,lastUpdatedAt:story.updated,isModified:true,hasDocument:true},
    content:{storyContentVersion:7,document:packDocument(story.doc),settingsDirty:false,...encodeDirection(s),userScripts:exportScripts(story.scripts)},
    sakuraWriter:{version:1,cover:story.cover,titles:story.titles,doc:story.doc,shelf:story.shelf},
  }
}
export type Placeholder={ key:string; description:string; defaultValue:string }
export function findPlaceholders(story:Story):Placeholder[]{
  const s=story.settings
  const search=[story.title,story.description,plain(story.doc.runs),s.author,s.work,s.tags,s.genre,s.memory,s.note,s.system,s.prefill,
    ...Object.values(s.modelPresets).flatMap(m=>[m.system??'',m.prefill??'']),
    ...s.lorebook.entries.flatMap(e=>[e.displayName,e.text,...e.keys]),...s.lorebook.categories.map(c=>c.header),
    ...s.ephemeral.map(e=>e.text)].join('\n')
  return unique(Array.from(search.matchAll(/\$\{([^{}\n]+)\}/g),m=>m[1])).map(key=>({key,description:key,defaultValue:''}))
}
export function scenarioFile(story:Story,placeholders=findPlaceholders(story)){
  return {scenarioVersion:4,title:story.title,description:story.description,prompt:plain(story.doc.runs),
    tags:story.settings.tags.split(/[,，]/).map(x=>x.trim()).filter(Boolean),author:story.settings.author,
    placeholders:placeholders.map((p,order)=>({...p,order})),...encodeDirection(story.settings),cover:story.cover,userScripts:exportScripts(story.scripts,true)}
}
export interface Imported { story:Story; placeholders:Placeholder[]; warning?:string }
export function parseStory(raw:unknown,fallback='导入故事'):Imported{
  if(!isRecord(raw))throw new Error('无法识别故事文件')
  const content=object(raw.content??raw)
  const meta=object(raw.metadata??raw)
  const ext=object(raw.sakuraWriter)
  const story=createStory(asString(meta.title,fallback))
  story.description=asString(meta.description)
  story.favorite=meta.favorite===true
  story.created=asNumber(meta.createdAt,Date.now(),0,9e15)
  story.settings=readDirection(content)
  if(meta.isTA===true)story.settings.mode='adventure'
  story.titles=strings(ext.titles).slice(0,50)
  const cover=asString(ext.cover??raw.cover)
  if(coverUrl(cover))story.cover=cover
  let warning:string|undefined
  if(typeof content.document==='string'&&content.document){
    const result=unpackDocument(content.document,ext.doc)
    story.doc=result.doc
    warning=result.warning
  }else if(typeof raw.prompt==='string')story.doc=createDoc(raw.prompt)
  else story.doc=readLegacy(content.story??content.text??(content.fragments?content:undefined))
  const placeholders=findPlaceholders(story)
  for(const v of recordList(raw.placeholders)){
    const key=asString(v.key)
    const match=placeholders.find(p=>p.key===key)
    if(match)Object.assign(match,{description:asString(v.description,key),defaultValue:asString(v.defaultValue)})
  }
  if(Array.isArray(content.userScripts)&&content.userScripts.length){
    story.scripts=[]
    for(const item of content.userScripts.slice(0,100)){
      try{story.scripts.push(parseScript(item))}catch{ /* Malformed scripts must not prevent opening a manuscript. */ }
    }
    const skipped=content.userScripts.length-story.scripts.length
    warning=[warning,'附带的脚本已停用'+(skipped?'，跳过 '+skipped+' 项无效或过大的脚本':'')].filter(Boolean).join('。')
  }
  return {story,placeholders:raw.scenarioVersion||raw.prompt?placeholders:[],warning}
}
