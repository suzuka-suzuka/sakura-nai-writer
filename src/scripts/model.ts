import { asArray, asNumber, asString, isRecord, uid } from '../core/utils'
import type { Direction, SelectionRange } from '../core/types'

type Scalar=string|boolean|number
export interface ConfigField {
  name:string
  prettyName:string
  type:'string'|'number'|'boolean'|'select'
  description:string
  multiline:boolean
  default:Scalar
  min?:number
  max?:number
  decimal?:number
  options:{label:string;value:Scalar}[]
}
export interface ScriptDefinition {
  compatibilityVersion:string
  exportVersion:string
  code:string
  createdAt:number
  updatedAt:number
  id:string
  name:string
  description:string
  author:string
  version:string
  config:ConfigField[]
  memoryLimit:number
}
export type UserScript={
  containerId:string
  script:ScriptDefinition
  isEnabled:boolean
  isLocked:boolean
  config:Record<string,Scalar>
  storage:Record<string,unknown>
  permissions:string[]
}
export interface ScriptData {
  title:string
  description:string
  storyId:string
  model:string
  parameters:Direction['parameters']
  mode:Direction['mode']
  memory:string
  note:string
  system:string
  prefill:string
  lorebook:Direction['lorebook']
  text:string
  step:number
  selection:SelectionRange
}
export interface ScriptMessage {role:'system'|'user'|'assistant';content:string}
export type ScriptEvent=
  |{type:'manual'|'before';data:ScriptData;dryRun:boolean;item:UserScript}
  |{type:'context';messages:ScriptMessage[];dryRun:boolean}
  |{type:'after';text:string}
export interface ScriptResult {
  data?:ScriptData
  hooks:string[]
  log:string[]
  storage:Record<string,unknown>
  text?:string
  messages?:ScriptMessage[]
  stop?:boolean
}
export const scriptsSuspended=typeof location!=='undefined'&&new URLSearchParams(location.search).get('noscript')==='true'
export const codeLimit=512*1024
const scalar=(value:unknown):value is Scalar=>typeof value==='string'||typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value))
const key=(s:string)=>s.length>0&&s.length<150&&!Object.hasOwn(Object.prototype,s)
function parseField(f:Record<string,unknown>):ConfigField {
  const name=asString(f.name)
  const options=asArray(f.options).filter(isRecord).map(v=>({label:asString(v.label,String(v.value)),value:scalar(v.value)?v.value:''}))
  const type=f.type==='boolean'||f.type==='number'?f.type:options.length?'select':'string'
  return {name,prettyName:asString(f.prettyName)||name,type,description:asString(f.description),multiline:f.multiline===true,options,
    default:scalar(f.default)?f.default:(options[0]?.value??(type==='number'?0:type==='boolean'?false:'')),
    min:typeof f.min==='number'?f.min:undefined,max:typeof f.max==='number'?f.max:undefined,decimal:typeof f.decimal==='number'?f.decimal:undefined}
}
export function parseScript(raw:unknown,name='新建脚本'):UserScript{
  const container=isRecord(raw)?raw:{}
  const def=isRecord(container.script)?container.script:container
  const code=typeof raw==='string'?raw:def.code
  if(typeof code!=='string')throw new Error('找不到脚本代码')
  if(code.length>codeLimit)throw new Error('单个脚本最多 512 K 字符')
  const config=asArray(def.config).filter(isRecord).map(parseField).filter(f=>key(f.name)).slice(0,200)
  const values=isRecord(container.script)&&isRecord(container.config)?container.config:{}
  const storage=isRecord(container.storage)?container.storage:{}
  const now=Date.now()
  return {
    containerId:uid(),isEnabled:false,isLocked:false,permissions:[],
    storage:JSON.stringify(storage).length<524288?storage:{},
    config:Object.fromEntries(config.map(f=>{
      const value=values[f.name]
      return [f.name,scalar(value)?value:f.default]
    })),
    script:{code,name:asString(def.name,name),description:asString(def.description),author:asString(def.author),id:asString(def.id)||uid(),
      version:asString(def.version,'1.0.0'),compatibilityVersion:asString(def.compatibilityVersion,'naiscript-1.0'),exportVersion:asString(def.exportVersion,'1.0'),
      createdAt:asNumber(def.createdAt,now,0,9e15),updatedAt:asNumber(def.updatedAt,now,0,9e15),memoryLimit:asNumber(def.memoryLimit,8,1,32),config},
  }
}
export function exportScripts(scripts:UserScript[]=[],scenario=false) {
  return scripts.map(s=>({...s,isEnabled:false,permissions:[],storage:scenario?{}:s.storage}))
}
export function exampleScript(auto:boolean){
  return parseScript(auto?{
    name:'续写风格提示',description:'每次续写临时补充作者注，保留原稿设置。',
    config:[{name:'style',prettyName:'写作风格',type:'string',default:'用具体动作表现情绪。'}],
    code:`api.v1.hooks.register('onBeforeContextBuild', async () => {
  const style: string = await api.v1.config.get('style')
  const note = await api.v1.an.get()
  await api.v1.an.set([note, style].filter(Boolean).join('\\n'))
})`,
  }:{
    name:'插入分场符',description:'在文末另起一段，插入可自定义的分场符。',
    config:[{name:'divider',prettyName:'分场符',type:'string',default:'⁂'}],
    code:`const divider: string = await api.v1.config.get('divider')
await api.v1.document.appendParagraph({ text: divider })
api.v1.log('已在文末插入分场符')`,
  })
}
