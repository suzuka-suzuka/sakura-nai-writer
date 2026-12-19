import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { blankEndpoint, connectionFromDraft, loadSakuraConfig, parseSakuraUrl, rootOf } from '../src/core/endpoint'
import { clearKeys, persistEndpoint, readEndpoint, saveSetting, setting } from '../src/core/storage'
import { customEndpoint, defaultEndpoint, OFFICIAL } from '../src/core/models'
import { probeConnection } from '../src/core/transport'

const url='https://relay.example.test/novel'
const sakura={...blankEndpoint(url),key:'skr_local-text-sample',remember:true}
const custom={...customEndpoint,url:'https://my.example.test',key:'custom-local-sample',remember:true}
const official={...defaultEndpoint,key:'pst-local-sample',remember:true}

test('Sakura config is public, accepts a root path and disables malformed or missing addresses',()=>{
  const config=JSON.parse(readFileSync('public/connection.config.json','utf8'))
  assert.deepEqual(Object.keys(config),['sakura'])
  assert.deepEqual(Object.keys(config.sakura),['url'])
  assert.equal(parseSakuraUrl({sakura:{url:' https://RELAY.example.test/novel/ ',secret:'ignored'}}),url)
  for(const invalid of [null,{},[],{url}, {sakura:null},...[123,'','missing-host','ftp://no.invalid',OFFICIAL,
    'https://user:secret@email.test','https://a.invalid?q=secret','https://a.invalid/#target'].map(url=>({sakura:{url}}))])
    assert.equal(parseSakuraUrl(invalid),null)
  assert.equal(blankEndpoint(null).provider,'official')
  assert.equal(blankEndpoint(url).provider,'sakura')
  assert.equal(blankEndpoint(url,'custom').url,'')
  assert.equal(blankEndpoint(url,'official').url,OFFICIAL)
  assert.equal(rootOf(sakura),url)
  assert.equal(sakura.nativeEncoding,'tokens')
  assert.throws(()=>connectionFromDraft(sakura,null),/不可用/)
  assert.throws(()=>connectionFromDraft(sakura,'https://other.example.test'),/不可用/)
  assert.throws(()=>connectionFromDraft({...sakura,key:''},url),/Sakura Key/)
  assert.throws(()=>connectionFromDraft({...sakura,key:'Bearer pst-sample'},url),/官方密钥/)
  assert.throws(()=>connectionFromDraft({...sakura,key:'CDK-sample'},url),/兑换/)
  assert.throws(()=>connectionFromDraft({...official,key:'skr_example'},url),/Sakura Key/)
  assert.deepEqual(connectionFromDraft({...sakura,key:' Bearer '+sakura.key+'  '},url),sakura)
})

test('the public config has a 15s deadline, accepts slow responses and limits redirects to this origin',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let requests=0
  const fetchConfig=t.mock.method(globalThis,'fetch',async(path:string,init:RequestInit)=>{
    assert.equal(path,'./connection.config.json')
    assert.equal(init.mode,'same-origin')
    assert.equal(init.redirect,'follow')
    assert.equal(init.credentials,'omit')
    assert.equal(init.cache,'no-store')
    assert.equal(init.headers,undefined)
    return new Promise<Response>((resolve,reject)=>{
      if(++requests===1)setTimeout(()=>resolve(Response.json({sakura:{url}})),6_000)
      init.signal?.addEventListener('abort',()=>reject(init.signal?.reason),{once:true})
    })
  })
  const signal=new AbortController().signal
  const slow=loadSakuraConfig(signal)
  t.mock.timers.tick(6000)
  assert.deepEqual(await slow,{status:'ready',url})
  const stalled=loadSakuraConfig(signal)
  const pending=fetchConfig.mock.calls[1].arguments[1] as RequestInit
  t.mock.timers.tick(14_999)
  assert.equal(pending.signal?.aborted,false)
  t.mock.timers.tick(1)
  assert.equal(pending.signal?.aborted,true)
  assert.deepEqual(await stalled,{status:'unavailable',url:null,reason:'请求超时',retryable:true})
  assert.equal(signal.aborted,false)
})

test('three encrypted profiles retain their own keys, even if custom and Sakura URLs match',async()=>{
  await clearKeys()
  assert.deepEqual(await readEndpoint(undefined,url),blankEndpoint(url))
  await persistEndpoint(official)
  assert.deepEqual(await readEndpoint(undefined,url),official)
  const sameHost={...custom,url}
  await persistEndpoint(sameHost)
  assert.deepEqual(await readEndpoint(undefined,url),sameHost)
  assert.equal((await readEndpoint('sakura',url)).key,'')
  await persistEndpoint(sakura)
  assert.deepEqual(await readEndpoint(undefined,url),sakura)
  for(const item of [official,sameHost,sakura]){
    assert.deepEqual(await readEndpoint(item.provider,url),item)
    const meta=await setting('profile:'+item.provider,{})
    assert.ok(!JSON.stringify(meta).includes(item.key))
  }
  await clearKeys()
  for(const item of [official,sameHost,sakura]){
    assert.equal((await readEndpoint(item.provider,url)).key,'')
    assert.equal(await setting('profile:'+item.provider,null),null)
  }
})

test('replacing or disabling the configured host keeps the last address and never moves its key to another server',async()=>{
  await clearKeys()
  await persistEndpoint({...sakura,models:['glm-4-6'],quota:8192})
  for(const replacement of [null,url+'-two','https://next.example.test/novel']){
    const active=await readEndpoint(undefined,replacement)
    assert.equal(active.provider,'custom')
    assert.equal(active.url,url)
    assert.equal(active.key,sakura.key)
    const selection=await readEndpoint('sakura',replacement)
    assert.equal(selection.url,replacement??'')
    assert.equal(selection.key,'')
    assert.equal(selection.models,undefined)
    assert.equal(selection.quota,undefined)
  }
  assert.equal((await readEndpoint(undefined,url)).provider,'sakura')
  await clearKeys()
})

async function saveLegacyProfile(){
  await clearKeys()
  const legacy={...custom,url}
  await persistEndpoint(legacy)
  const saved={...await setting('endpoint',{} as { profileVersion?:number })}
  delete saved.profileVersion
  await saveSetting('profile:custom',saved)
  await saveSetting('endpoint',saved)
  return legacy
}

test('legacy manually entered relay roots are recognized after decrypting, without aliasing a different prefix',async()=>{
  const legacy=await saveLegacyProfile()
  const recognized=await readEndpoint(undefined,url)
  assert.deepEqual(recognized,{...legacy,provider:'sakura'})
  assert.equal((await readEndpoint('custom',url)).key,'')
  assert.deepEqual(await readEndpoint('sakura',url),recognized)
  assert.deepEqual(await readEndpoint(undefined,url+'/other'),legacy)
  assert.equal((await readEndpoint('sakura',url+'/other')).key,'')
  await persistEndpoint(recognized)
  assert.equal(await setting('profile:custom',null),null)
  await persistEndpoint(custom)
  assert.deepEqual(await readEndpoint('sakura',url),recognized)
  assert.deepEqual(await readEndpoint('custom',url),custom)
  await clearKeys()
})

test('the first save of a different custom host preserves the previous manual Sakura connection',async()=>{
  const legacy=await saveLegacyProfile()
  await persistEndpoint(custom,url)
  assert.deepEqual(await readEndpoint(undefined,url),custom)
  assert.deepEqual(await readEndpoint('custom',url),custom)
  assert.deepEqual(await readEndpoint('sakura',url),{...legacy,provider:'sakura'})
  await clearKeys()
})

test('Sakura probes use only its own root and reject image-only access even if the account request succeeded',async t=>{
  const seen:string[]=[]
  let code=200,subscription:unknown={tier:3,active:true,perks:{contextTokens:8192},relay:{purpose:'text'}}
  t.mock.method(globalThis,'fetch',async(input:string,init:RequestInit)=>{
    assert.equal(init.method,'GET')
    assert.equal(init.body,undefined)
    assert.equal(init.redirect,'error')
    assert.equal(new Headers(init.headers).get('Authorization'),'Bearer '+sakura.key)
    seen.push(input)
    return input.endsWith('/models')?Response.json({data:['glm-4-6','xialong-v1']},{status:code}):Response.json(subscription)
  })
  const probe=()=>probeConnection(sakura,new AbortController().signal)
  const active=await probe()
  assert.equal(active.provider,'sakura')
  assert.deepEqual(active.models,['glm-4-6','xialong-v1'])
  assert.equal(active.quota,8192)
  assert.deepEqual(seen.sort(),[url+'/oa/v1/models',url+'/user/subscription'])
  code=403
  subscription={tier:3,active:true,relay:{unit:'Anlas',balance:200}}
  await assert.rejects(probe(),/绘图密钥/)
  subscription={tier:3,active:true}
  await assert.rejects(probe(),/HTTP 403.*小说/)
  code=401
  await assert.rejects(probe(),/HTTP 401/)
  code=200
  subscription={tier:3,active:false}
  await assert.rejects(probe(),/停用或过期/)
})
