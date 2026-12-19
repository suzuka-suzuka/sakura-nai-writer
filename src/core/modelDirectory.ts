import { ERATO, KAYRA, XIALONG, modelName, models, modern, protocolFor, validModel } from './models'
import type { Endpoint } from './types'

const nativeModels=[KAYRA,ERATO]

// Keep the server's list intact. Native generation has no corresponding discovery endpoint.
export function modelDirectory(endpoint:Endpoint,current=''){
  const listed=[...new Set(endpoint.models?.filter(validModel))]
  const known=new Set(listed)
  const native=nativeModels.filter(id=>!known.has(id))
  const other=models.map(m=>m.id).filter(id=>!known.has(id)&&!nativeModels.includes(id))
  const listedTitle=listed.some(id=>!modern(id)&&models.some(m=>m.id===id))?'服务模型列表':'OpenAI 兼容模型'
  const groups=[
    {label:'接口返回',ids:listed},
    {label:'内置 · OpenAI 兼容',ids:other.filter(modern)},
    {label:'内置 · NovelAI 原生',ids:native},
    {label:'旧版模型',ids:other.filter(id=>!modern(id))},
  ]
  if(current&&!groups.some(g=>g.ids.includes(current)))groups.push({label:'自定义模型',ids:[current]})
  return {listed,listedTitle,native,groups:groups.filter(g=>g.ids.length)}
}

export function officialTier(endpoint:Endpoint){
  if(endpoint.provider==='official'&&endpoint.tier!==undefined)
    return ['试用','Tablet','Scroll','Opus'][endpoint.tier]
}

export function needsOpus(endpoint:Endpoint,id:string){
  return endpoint.provider==='official'&&(id===ERATO||id===XIALONG)
}

export function modelNotice(endpoint:Endpoint,id:string){
  const tier=officialTier(endpoint)
  if(endpoint.provider==='official'&&endpoint.subscriptionActive===false)return '订阅未激活，请检查官方账户。'
  if(needsOpus(endpoint,id)&&tier&&tier!=='Opus')return `${modelName(id)} 需要 Opus，当前为 ${tier}。`
  const listed=endpoint.models?.includes(id)
  if(endpoint.protocol==='completions'&&nativeModels.includes(id)&&!listed)
    return '已固定使用 Completions。使用原生模型时建议将请求协议改为自动。'
  if(endpoint.protocol==='native'&&modern(id))
    return '已固定使用原生生成。使用兼容模型时建议将请求协议改为自动。'
  if(protocolFor(id,endpoint.protocol)==='completions'&&endpoint.models&&!listed)
    return '兼容接口未列出当前模型，请确认服务是否支持。'
}
