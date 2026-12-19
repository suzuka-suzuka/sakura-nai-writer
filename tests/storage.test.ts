import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { openDB } from 'idb'
import { customEndpoint, defaultEndpoint } from '../src/core/models'
import { createStory } from '../src/core/story'
import { clearKeys, ConflictError, destroyStory, openLibrary, persistEndpoint, readEndpoint, readPrefs, readStory, saveSetting, saveStories, setting } from '../src/core/storage'
import { Studio } from '../src/studio'

class Session {
  [key:string]:unknown
  setItem(k:string,v:string){this[k]=v}
  getItem(k:string){return Object.hasOwn(this,k)?String(this[k]):null}
  removeItem(k:string){delete this[k]}
  clear(){for(const k of Object.keys(this))delete this[k]}
}
const session=new Session()
Object.defineProperty(globalThis,'sessionStorage',{value:session,configurable:true})
Object.defineProperty(globalThis,'BroadcastChannel',{value:undefined,configurable:true})

test('old preferences default to smart switching and a saved strategy survives reload',async()=>{
  const original=await setting('preferences',{})
  try{
    await saveSetting('preferences',{fontSize:22})
    assert.equal((await readPrefs()).modelSwitchStrategy,'smart')
    assert.equal((await readPrefs()).fontSize,22)
    await saveSetting('preferences',{modelSwitchStrategy:'invalid'})
    assert.equal((await readPrefs()).modelSwitchStrategy,'smart')
    await saveSetting('preferences',{modelSwitchStrategy:'keep'})
    assert.equal((await readPrefs()).modelSwitchStrategy,'keep')
  }finally{await saveSetting('preferences',original)}
})

test('initial examples are seeded once, saves are transactional and stale tabs cannot overwrite',async()=>{
  const library=await openLibrary()
  assert.equal(library.stories.length,3)
  const next=await openLibrary()
  assert.deepEqual(next.stories,library.stories)
  const [saved]=await saveStories([createStory('第一页','the text')])
  const copy={...saved}
  const [latest]=await saveStories([{...saved,title:'更新的标题'}])
  assert.equal(latest.revision,2)
  const other=createStory('额外稿件')
  await assert.rejects(saveStories([other,{...copy,title:'来自过期页面'}]),ConflictError)
  assert.equal(await readStory(other.id),undefined)
  assert.equal((await readStory(saved.id))?.title,'更新的标题')
  await assert.rejects(destroyStory(saved.id,2),ConflictError)
  const [trashed]=await saveStories([{...latest,deleted:Date.now()}])
  await destroyStory(saved.id,trashed.revision)
  assert.equal(await readStory(saved.id),undefined)
})
test('a synchronous clone failure also rolls back the earlier items and the pending draft can be retried',async()=>{
  const first=createStory('前一篇')
  const bad={...createStory('不可保存的内容'),invalid:()=>false}
  await assert.rejects(saveStories([first,bad]),{name:'DataCloneError'})
  assert.equal(await readStory(first.id),undefined)
  assert.equal((await openLibrary()).stories.some(s=>s.id===first.id),false)
  const w=new Studio()
  await w.init()
  await w.add([first])
  w.patch({title:'仍然在编辑器里',description:bad.invalid as unknown as string})
  assert.equal(await w.flush(),false)
  assert.equal(w.state.saving,'failed')
  assert.equal((await readStory(first.id))?.title,'前一篇')
  assert.equal(w.story.title,'仍然在编辑器里')
  w.patch({description:'可保存'})
  assert.equal(await w.flush(),true)
  assert.equal((await readStory(first.id))?.title,'仍然在编辑器里')
  assert.equal(w.state.saving,'saved')
  w.dispose()
})
test('session credentials, encrypted device credentials and endpoint history stay isolated',async()=>{
  await clearKeys()
  assert.equal((await readEndpoint()).nativeEncoding,'tokens')
  assert.equal((await readEndpoint('custom')).nativeEncoding,'text')
  const a={...defaultEndpoint,key:'fake-official-secret'}
  const b={...customEndpoint,url:'https://sample.invalid/naiproxy/',key:'fake-custom-secret',remember:true}
  await persistEndpoint(a)
  const db=await openDB('sakura-writer')
  assert.equal((await readEndpoint()).key,a.key)
  assert.equal(await db.count('secrets'),0)
  assert.ok(!JSON.stringify(session).includes(a.key))
  await persistEndpoint(b)
  assert.equal((await readEndpoint('official')).key,a.key)
  assert.equal((await readEndpoint()).key,b.key)
  assert.equal((await readEndpoint()).url,'https://sample.invalid/naiproxy')
  assert.equal(await db.count('secrets'),1)
  assert.equal((await setting<CryptoKey|undefined>('device-key',undefined))?.extractable,false)
  const records=JSON.stringify([await db.getAll('settings'),await db.getAll('secrets'),await db.getAll('manuscripts')])
  for(const key of [a.key,b.key])assert.ok(!records.includes(key))
  session.clear()
  assert.equal((await readEndpoint('official')).key,'')
  assert.equal((await readEndpoint('custom')).key,b.key)
  await persistEndpoint({...b,url:'https://new.invalid/relay/',key:'different-key'})
  assert.equal(await db.count('secrets'),1)
  assert.equal(await db.get('secrets','custom|https://sample.invalid/naiproxy'),undefined)
  assert.equal((await readEndpoint('custom')).key,'different-key')
  await persistEndpoint({...b,remember:false})
  assert.equal(await db.count('secrets'),0)
  assert.equal((await readEndpoint()).key,b.key)
  await clearKeys()
  assert.equal((await readEndpoint()).key,'')
  assert.equal(Object.keys(session).length,0)
  db.close()
})
test('a simultaneous edit becomes a named local copy and retains the other tab',async()=>{
  const a=new Studio(),b=new Studio()
  await a.init();await b.init()
  assert.ok(a.state.persistent&&b.state.persistent)
  assert.equal(a.story.id,b.story.id)
  const id=a.story.id
  a.patch({title:'先保存的改动'})
  b.patch({title:'正在写的稿件'})
  assert.equal(await a.flush(),true)
  assert.equal(await b.flush(),true)
  assert.notEqual(b.story.id,id)
  assert.equal((await readStory(id))?.title,'先保存的改动')
  assert.equal((await readStory(b.story.id))?.title,'正在写的稿件 · 本页副本')
  assert.match(b.state.notice?.text??'',/副本/)
  assert.equal(b.state.saving,'saved')
  b.dispose()
  a.dispose()
})
test('mutations during a save and repeated flushes produce one current manuscript',async()=>{
  const w=new Studio()
  await w.init()
  const [s]=await saveStories([createStory('测试保存')])
  await w.open(s.id)
  w.patch({title:'第一次'})
  const first=w.flush()
  w.patch({title:'第二次'})
  const second=w.flush()
  w.patch({description:'最后一次修改'})
  assert.deepEqual(await Promise.all([first,second,w.flush()]),[true,true,true])
  const final=await readStory(s.id)
  assert.equal(final?.description,'最后一次修改')
  assert.equal(final?.title,'第二次')
  assert.equal(w.story.id,s.id)
  assert.equal(w.story.revision,final?.revision)
  assert.equal(w.state.saving,'saved')
  w.dispose()
})
