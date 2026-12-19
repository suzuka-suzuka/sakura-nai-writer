import { customEndpoint, defaultEndpoint, OFFICIAL } from './models'
import type { Endpoint, Provider } from './types'
import { isRecord } from './utils'

export function baseUrl(input:string){
  const source=input.trim()
  if(!source)throw new Error('请填写服务根地址')
  let u:URL
  try { u=new URL(source) }catch{ throw new Error('请输入包含 https:// 或 http:// 的完整地址') }
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)
    throw new Error('地址只支持 HTTP(S)，不能包含账号、密码、查询参数或锚点')
  const path=u.pathname.replace(/\/+$/,'').replace(/\/(?:ai\/generate(?:-stream)?|(?:oa\/)?v1(?:\/(?:models|(?:chat\/)?completions))?|user\/subscription)$/i,'')
  return u.origin+path.replace(/\/+$/,'')
}
export function rootOf(endpoint:Pick<Endpoint,'provider'|'url'>) {
  return endpoint.provider==='official'?OFFICIAL:baseUrl(endpoint.url)
}
export function parseSakuraUrl(config:unknown):string|null {
  if(!isRecord(config)||!isRecord(config.sakura)||typeof config.sakura.url!=='string')return null
  try{
    const url=baseUrl(config.sakura.url)
    return url===OFFICIAL?null:url
  }catch{return null}
}
export type SakuraConfig =
  | {status:'loading';url:null;attempt:number}
  | {status:'ready';url:string}
  | {status:'unavailable';url:null;reason:string;retryable:boolean}

const configError=(reason:string,retryable=false):SakuraConfig=>({status:'unavailable',url:null,reason,retryable})

// Keep redirects within the writer's origin, including when mounted in a
// subdirectory. Only this public configuration request can follow redirects.
export async function loadSakuraConfig(signal:AbortSignal):Promise<SakuraConfig>{
  const request=new AbortController()
  const cancel=()=>request.abort()
  signal.addEventListener('abort',cancel,{once:true})
  const timeout=setTimeout(cancel,15_000)
  try{
    if(signal.aborted)cancel()
    const res=await fetch('./connection.config.json',{
      mode:'same-origin',redirect:'follow',cache:'no-store',credentials:'omit',priority:'high',signal:request.signal,
    })
    if(!res.ok)return configError('HTTP '+res.status,res.status===408||res.status>=500)
    const url=parseSakuraUrl(await res.json())
    return url?{status:'ready',url}:configError('服务地址缺失或无效')
  }catch(error){
    if(request.signal.aborted)return configError('请求超时',true)
    if(error instanceof SyntaxError)return configError('配置文件格式错误')
    return configError('网络连接失败',true)
  }finally{
    clearTimeout(timeout)
    signal.removeEventListener('abort',cancel)
  }
}
export function blankEndpoint(sakuraUrl:string|null,provider:Provider=sakuraUrl?'sakura':'official'):Endpoint {
  if(provider==='custom')return {...customEndpoint}
  if(provider==='sakura')return {...defaultEndpoint,provider,url:sakuraUrl??''}
  return {...defaultEndpoint}
}
export const providerLabels:Record<Provider,string>={sakura:'Sakura Key',official:'NovelAI 官方 Key',custom:'自定义接口'}

export function connectionFromDraft(draft:Endpoint,sakuraUrl:string|null):Endpoint {
  if(draft.provider==='sakura'&&(!sakuraUrl||draft.url!==sakuraUrl))
    throw new Error('Sakura 接口地址不可用，请刷新后重新选择')
  const url=rootOf(draft)
  if(draft.provider==='sakura'&&!draft.key.trim())throw new Error('请填写小说专用 Sakura Key')
  const key=cleanKey(draft.key)
  if(draft.provider==='sakura'&&/^pst[-_]/i.test(key))throw new Error('这是 NovelAI 官方密钥，请先选择「NovelAI 官方 Key」')
  if(draft.provider==='official'&&/^skr_/i.test(key))throw new Error('这是 Sakura Key，请先选择「Sakura Key」')
  if(draft.provider==='sakura'&&/^CDK-/i.test(key))throw new Error('请先兑换小说密钥，再粘贴 skr_ 开头的 Sakura Key')
  return {...draft,url,key}
}
export function withoutDiscovery(endpoint:Endpoint):Endpoint {
  return {...endpoint,models:undefined,tier:undefined,quota:undefined,subscriptionActive:undefined}
}
export function cleanKey(raw:string) {
  const key=raw.trim().replace(/^Bearer\s+/i,'')
  if(!key)throw new Error('请先设置 API 密钥')
  if(!/^[!-~]+$/.test(key))throw new Error('密钥中不能有空格、换行或非 ASCII 字符')
  return key
}
