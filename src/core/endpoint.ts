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
// The writer is statically hosted, sometimes in a subdirectory. Fetch only its
// public address config and never cache it with the offline application shell.
export async function loadSakuraUrl():Promise<string|null>{
  if(typeof window==='undefined')return null
  try{
    const res=await fetch('./connection.config.json',{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(3500)})
    return res.ok?parseSakuraUrl(await res.json()):null
  }catch{return null}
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
