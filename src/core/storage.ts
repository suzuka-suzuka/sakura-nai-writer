import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction, type StoreNames } from 'idb'
import type { Endpoint, Library, Preferences, Preset, Provider, Shelf, Story, StorySummary } from './types'
import { preferences } from './models'
import { blankEndpoint, cleanKey, rootOf, withoutDiscovery } from './endpoint'
import { examples } from './examples'
import { summary } from './story'
import { base64ToBytes, bytesToBase64 } from './utils'

type Sealed = { iv:string; contents:string }
interface WriterDB extends DBSchema {
  manuscripts:{key:string;value:Story}
  index:{key:string;value:StorySummary}
  settings:{key:string;value:unknown}
  secrets:{key:string;value:Sealed}
}
let opened:Promise<IDBPDatabase<WriterDB>>|undefined
function db(){
  return opened??=openDB<WriterDB>('sakura-writer',1,{
    upgrade(d){
      d.createObjectStore('manuscripts',{keyPath:'id'})
      d.createObjectStore('index',{keyPath:'id'})
      d.createObjectStore('settings')
      d.createObjectStore('secrets')
    },
  })
}
export async function setting<T>(key:string,fallback:T) {
  return (await (await db()).get('settings',key) as T|undefined)??fallback
}
export async function saveSetting<T>(key:string,value:T) {
  await (await db()).put('settings',value,key)
}
// An exception while cloning an object can happen before IndexedDB queues the
// request. Abort explicitly so prior writes in the same batch cannot commit.
async function atomic<Stores extends StoreNames<WriterDB>[],T>(
  stores:Stores,work:(tx:IDBPTransaction<WriterDB,Stores,'readwrite'>)=>Promise<T>,
){
  const tx=(await db()).transaction(stores,'readwrite')
  try{
    const result=await work(tx)
    await tx.done
    return result
  }catch(error){
    try{tx.abort()}catch{ /* The transaction has already been aborted. */ }
    await tx.done.catch(()=>undefined)
    throw error
  }
}
export async function openLibrary():Promise<Library> {
  return atomic(['settings','index','manuscripts'],async tx=>{
    if(!await tx.objectStore('settings').get('initialized')){
      const initial=examples()
      for(const [i,s] of initial.entries()){
        s.revision=1
        s.updated-=i
        await tx.objectStore('manuscripts').put(s)
        await tx.objectStore('index').put(summary(s))
      }
      await tx.objectStore('settings').put(initial[0].id,'current')
      await tx.objectStore('settings').put(true,'initialized')
    }
    const stories=await tx.objectStore('index').getAll()
    const shelves=(await tx.objectStore('settings').get('shelves')??[]) as Shelf[]
    const presets=(await tx.objectStore('settings').get('presets')??[]) as Preset[]
    return {stories,shelves,presets}
  })
}
export async function readStory(id:string){return (await db()).get('manuscripts',id)}
export async function allStories(){return (await db()).getAll('manuscripts')}
export async function searchManuscripts(term:string,signal:AbortSignal){
  const matches=new Set<string>()
  const tx=(await db()).transaction('manuscripts')
  let cursor=await tx.store.openCursor()
  while(cursor&&!signal.aborted){
    const story=cursor.value
    if(story.doc.runs.map(r=>r.text).join('').toLowerCase().includes(term))matches.add(story.id)
    cursor=await cursor.continue()
  }
  await tx.done
  return matches
}
export async function readPrefs():Promise<Preferences>{
  const prefs={...preferences,...await setting('preferences',{} as Partial<Preferences>)}
  if(!['smart','keep','independent'].includes(prefs.modelSwitchStrategy))prefs.modelSwitchStrategy=preferences.modelSwitchStrategy
  return prefs
}
export class ConflictError extends Error {}
export async function saveStories(stories:Story[]) {
  return atomic(['manuscripts','index'],async tx=>{
    const saved:Story[]=[]
    for(const story of stories){
      const prior=await tx.objectStore('index').get(story.id)
      if((prior?.revision??0)!==story.revision)throw new ConflictError('另一个标签页已修改这篇故事')
      const next={...story,revision:story.revision+1}
      await tx.objectStore('manuscripts').put(next)
      await tx.objectStore('index').put(summary(next))
      saved.push(next)
    }
    return saved
  })
}
export async function destroyStory(id:string,revision:number){
  return atomic(['manuscripts','index'],async tx=>{
    const prior=await tx.objectStore('index').get(id)
    if(!prior?.deleted||prior.revision!==revision)throw new ConflictError('故事状态已改变，请刷新后重试')
    await tx.objectStore('manuscripts').delete(id)
    await tx.objectStore('index').delete(id)
  })
}

// A non-exportable per-origin key keeps credentials out of plaintext storage
// and archives. It does not protect against scripts running on this origin.
async function deviceKey() {
  if(!globalThis.crypto?.subtle)throw new Error('此环境无法加密保存密钥，请使用 HTTPS 或 localhost')
  const d=await db()
  const existing=await d.get('settings','device-key') as CryptoKey|undefined
  if(existing)return existing
  const created=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const tx=d.transaction('settings','readwrite')
  const key=await tx.store.get('device-key') as CryptoKey|undefined
  if(!key)await tx.store.put(created,'device-key')
  await tx.done
  return key??created
}
type SavedEndpoint=Omit<Endpoint,'key'>&{profileVersion?:number}
const identity=(endpoint:SavedEndpoint)=>endpoint.provider+'|'+rootOf(endpoint)
const legacyCustom=(item:SavedEndpoint)=>item.provider==='custom'&&!item.profileVersion
const legacySakura=(item:SavedEndpoint|null|undefined,url?:string|null)=>
  !!url&&item?.url===url&&legacyCustom(item)
const ephemeral=(id:string)=>'writer:session:'+id
const encoder=new TextEncoder()
async function sealEndpoint(endpoint:Endpoint) {
  const {key,...safe}=endpoint
  const id=identity(endpoint)
  const meta:SavedEndpoint={...safe,url:rootOf(endpoint),profileVersion:2}
  const remember=!!key&&safe.remember
  let sealed:Sealed|undefined
  if(key&&globalThis.crypto?.subtle){
    const iv=crypto.getRandomValues(new Uint8Array(12))
    const contents=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(id)},await deviceKey(),encoder.encode(cleanKey(key)))
    sealed={iv:bytesToBase64(iv),contents:bytesToBase64(new Uint8Array(contents))}
  }else if(remember)throw new Error('此环境无法加密保存密钥，请使用 HTTPS 或 localhost')
  return {id,meta,sealed,remember}
}
export async function persistEndpoint(endpoint:Endpoint,sakuraUrl:string|null=null) {
  const current=await sealEndpoint(endpoint)
  // Until the first save, pre-Sakura profiles still use the custom key slot.
  // Re-seal the old key before overwriting that slot, bound to the same URL.
  let migration:typeof current|undefined
  if(endpoint.provider==='custom'&&sakuraUrl&&legacySakura(await setting<SavedEndpoint|null>('profile:custom',null),sakuraUrl)){
    const prior=await readEndpoint('sakura',sakuraUrl)
    if(prior.key)migration=await sealEndpoint(prior)
  }
  const remove=new Set<string>()
  const records=await atomic(['settings','secrets'],async tx=>{
    const settings=tx.objectStore('settings'),secrets=tx.objectStore('secrets')
    const custom=await settings.get('profile:custom') as SavedEndpoint|undefined
    const records=[current]
    if(migration&&legacySakura(custom,sakuraUrl)&&!await settings.get('profile:sakura'))records.unshift(migration)
    if(endpoint.provider==='sakura'&&custom&&legacySakura(custom,current.meta.url)){
      remove.add(identity(custom))
      await settings.delete('profile:custom')
    }
    for(const {meta,id,remember,sealed} of records){
      const slot='profile:'+meta.provider
      const previous=await settings.get(slot) as SavedEndpoint|undefined
      if(previous?.url&&identity(previous)!==id)remove.add(identity(previous))
      await settings.put(meta,slot)
      if(remember&&sealed)await secrets.put(sealed,id)
      else await secrets.delete(id)
    }
    for(const stale of remove)await secrets.delete(stale)
    await settings.put(current.meta,'endpoint')
    return records
  })
  try{
    for(const stale of remove)sessionStorage.removeItem(ephemeral(stale))
    for(const {id,remember,sealed} of records){
      if(!remember&&sealed)sessionStorage.setItem(ephemeral(id),JSON.stringify(sealed))
      else sessionStorage.removeItem(ephemeral(id))
    }
  }catch{ /* Non-remembered keys still work in memory when session storage is blocked. */ }
}
// Read the active profile once, independently of the site configuration.
// Only a dedicated Sakura profile or an old, pre-selector custom profile
// may be relabelled when the configured URL arrives.
export async function readActiveProfile(){
  const saved=await setting<SavedEndpoint|null>('endpoint',null)
  if(!saved?.url)return null
  return {endpoint:await unlockEndpoint(saved),matchSakura:saved.provider==='sakura'||legacyCustom(saved)}
}
export async function readEndpoint(provider?:Provider,sakuraUrl?:string|null):Promise<Endpoint>{
  const fallback=blankEndpoint(sakuraUrl??null,provider)
  const load=(key:string)=>setting<SavedEndpoint|null>(key,null)
  let saved=await load(provider?'profile:'+provider:'endpoint')
  // Only recognize an old manually entered Sakura root if the complete stored
  // URL matches. A changed or missing preset must never redirect a saved key.
  if(provider==='sakura'&&sakuraUrl!==undefined&&saved?.url!==sakuraUrl){
    const legacy=await load('profile:custom')
    if(!legacySakura(legacy,sakuraUrl))return fallback
    saved=legacy
  }
  if(!saved||!saved.url)return fallback
  const retired=saved.provider==='sakura'&&sakuraUrl!==undefined&&saved.url!==sakuraUrl
  const source=legacySakura(saved,sakuraUrl)?'sakura':retired?'custom':saved.provider
  if(provider&&source!==provider)return fallback
  return {...await unlockEndpoint(saved),provider:source}
}
async function unlockEndpoint(saved:SavedEndpoint):Promise<Endpoint>{
  const endpoint={...saved,key:''}
  delete endpoint.profileVersion
  // The encrypted record is bound to its original provider and URL.
  const id=identity(endpoint)
  try{
    const sealed=endpoint.remember?await (await db()).get('secrets',id):JSON.parse(sessionStorage.getItem(ephemeral(id))??'null') as Sealed|null
    if(sealed){
      const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:base64ToBytes(sealed.iv),additionalData:encoder.encode(id)},await deviceKey(),base64ToBytes(sealed.contents))
      endpoint.key=new TextDecoder().decode(bytes)
    }
  }catch{endpoint.key=''}
  return endpoint.key?endpoint:withoutDiscovery(endpoint)
}
export async function clearKeys(){
  const d=await db()
  const tx=d.transaction(['secrets','settings'],'readwrite')
  await tx.objectStore('secrets').clear()
  await tx.objectStore('settings').delete('device-key')
  for(const key of ['endpoint','profile:official','profile:sakura','profile:custom'])await tx.objectStore('settings').delete(key)
  await tx.done
  try{
    for(const key of Object.keys(sessionStorage))if(key.startsWith('writer:session:'))sessionStorage.removeItem(key)
  }catch{ /* The device key was deleted, so any session ciphertext is unreadable. */ }
}
