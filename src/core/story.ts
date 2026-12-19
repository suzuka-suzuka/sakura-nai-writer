import type { Bias, Category, Direction, LoreEntry, Placement, Preferences, Preset, Story, StorySummary } from './types'
import { defaultPreset, preferences } from './models'
import { characterCount, uid, unique } from './utils'
import { createDoc, plain, run, slice } from './manuscript'

export function placement(values:Partial<Placement>={}):Placement {
  return {prefix:'',suffix:'\n',tokenBudget:1,reservedTokens:0,budgetPriority:400,trimDirection:'trimBottom',
    insertionType:'newline',maximumTrimType:'sentence',insertionPosition:-1,...values}
}
export const newBias = ():Bias => ({
  id:uid(),phrases:[],bias:0,enabled:true,ensureSequenceFinish:false,generateOnce:true,whenInactive:false,
})
export function activeBans(s:Direction){
  const extra=(s.banGroups??[]).filter(g=>g.enabled).flatMap(g=>g.phrases)
  return unique([...(s.banEnabled===false?[]:s.ban),...extra])
}
export function loreEntry(displayName='',text='',keys:string[]=[]):LoreEntry {
  return { id:uid(), displayName,text,keys,enabled:true,forceActivation:false,nonStoryActivatable:false,
    searchRange:1000,keyRelative:false,category:'',loreBiasGroups:[],contextConfig:placement(),conditions:[],
    matchAll:false,requireConditions:false,hidden:false,notes:'',lastUpdatedAt:Date.now() }
}
export function newCategory(name:string): Category {
  return {id:uid(),name,enabled:true,subcontext:false,contextConfig:placement(),header:'',bias:[],useCategoryDefaults:false,defaultPlacement:placement()}
}
export function categoryEntry(category?:Category):LoreEntry {
  const item=loreEntry()
  if(category){
    item.category=category.id
    if(category.useCategoryDefaults&&category.defaultPlacement)item.contextConfig={...category.defaultPlacement}
  }
  return item
}
export function direction(prefs:Preferences=preferences,presets:Preset[]=[]):Direction {
  const base=defaultPreset(prefs.model,prefs.defaultPreset,presets)
  return {model:prefs.model,preset:base.id,parameters:structuredClone(base.parameters),modelPresets:{},
    mode:'story',prefix:prefs.defaultModule,contextSize:0,memory:'',note:'',genre:'',tags:'',author:'',work:'',system:'',prefill:'',
    stop:[],ban:[],bias:[],banBrackets:true,defaultBias:false,preamble:false,dynamicPenaltyRange:false,lorebook:{entries:[],categories:[]},ephemeral:[],
    placement:{
      memory:placement({budgetPriority:800,insertionPosition:0}),
      note:placement({budgetPriority:-400,insertionPosition:-4,reservedTokens:1}),
      story:placement({suffix:'',budgetPriority:0,trimDirection:'trimTop',maximumTrimType:'token',reservedTokens:512}),
    },
  }
}
export function createStory(title='未命名故事',text='',prefs:Preferences=preferences,presets:Preset[]=[]):Story {
  const now=Date.now()
  return {id:uid(),title,description:'',cover:'',favorite:false,shelf:'',created:now,updated:now,deleted:0,revision:0,
    doc:createDoc(text),settings:direction(prefs,presets),titles:[]}
}
export function duplicateStory(s:Story,title=s.title+' · 副本'):Story {
  const now=Date.now()
  return {...structuredClone(s),id:uid(),title,updated:now,created:now,deleted:0,favorite:false,revision:0}
}
export function summary(s:Story):StorySummary {
  const {doc,settings,id,title,description,cover,favorite,shelf,created,updated,deleted,revision}=s
  const text=plain(doc.runs)
  return {id,title,description,cover,favorite,shelf,created,updated,deleted,revision,preview:text.slice(0,220).trim().replace(/\s+/g,' '),characters:characterCount(text),mode:settings.mode}
}
export const buildAttg = (s:Direction) => {
  const parts=[['Author',s.author],['Title',s.work],['Tags',s.tags],['Genre',s.genre]]
    .filter(([,v])=>v.trim()).map(([k,v])=>k+': '+v.trim())
  return parts.length?'[ '+parts.join('; ')+' ]':''
}
export function replacePlaceholders(s:Story,values:Record<string,string>) {
  const replace = (text:string) => text.replace(/\$\{([^{}]+)\}/g,(raw,key)=>Object.hasOwn(values,key)?values[key]:raw)
  const copy=structuredClone(s)
  copy.title=replace(s.title)
  copy.description=replace(s.description)
  const runs=s.doc.runs,parts=[]
  let offset=0
  for(const match of plain(runs).matchAll(/\$\{([^{}\n]+)\}/g)){
    if(!Object.hasOwn(values,match[1]))continue
    const source=slice(runs,match.index,match.index+1)[0]
    parts.push(...slice(runs,offset,match.index),...run(values[match[1]],source.origin,source.style))
    offset=match.index+match[0].length
  }
  copy.doc=createDoc(parts.concat(slice(runs,offset)))
  for(const key of ['memory','note','author','work','genre','tags','system','prefill'] as const) copy.settings[key]=replace(copy.settings[key])
  for(const saved of Object.values(copy.settings.modelPresets)){
    if(saved.system)saved.system=replace(saved.system)
    if(saved.prefill)saved.prefill=replace(saved.prefill)
  }
  copy.settings.lorebook.entries.forEach(e=>{
    e.displayName=replace(e.displayName)
    e.text=replace(e.text)
    e.keys=e.keys.map(replace)
  })
  for(const v of copy.settings.ephemeral)v.text=replace(v.text)
  for(const c of copy.settings.lorebook.categories)c.header=replace(c.header)
  return copy
}
