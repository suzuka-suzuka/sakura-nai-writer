import test from 'node:test'
import assert from 'node:assert/strict'
import { customEndpoint, defaultEndpoint, ERATO, EUTERPE, GLM, KAYRA, SIGURD, XIALONG } from '../src/core/models'
import { modelDirectory, modelNotice, needsOpus, officialTier } from '../src/core/modelDirectory'
import { withoutDiscovery } from '../src/core/endpoint'

const relay={...customEndpoint,models:[GLM,XIALONG],tier:3,subscriptionActive:true,quota:8192}

test('the two-model relay list and native choices stay separate, without modifying discovery data',()=>{
  const {listed,native,groups}=modelDirectory(relay,KAYRA)
  assert.deepEqual(listed,[GLM,XIALONG])
  assert.deepEqual(native,[KAYRA,ERATO])
  assert.deepEqual(groups.map(group=>group.ids),[listed,native,[EUTERPE,SIGURD]])
  assert.deepEqual(relay.models,[GLM,XIALONG])
  for(const id of [GLM,XIALONG,KAYRA,ERATO,EUTERPE,SIGURD])assert.equal(modelNotice(relay,id),undefined)
})

test('reported native and third-party models only appear once alongside manual IDs',()=>{
  const {listed,native,groups}=modelDirectory({...relay,models:[GLM,GLM,KAYRA,'user/special','bad id']},'user/other')
  assert.deepEqual(listed,[GLM,KAYRA,'user/special'])
  assert.deepEqual(native,[ERATO])
  assert.deepEqual(groups.flatMap(g=>g.ids),[GLM,KAYRA,'user/special',XIALONG,ERATO,EUTERPE,SIGURD,'user/other'])
  assert.deepEqual(modelDirectory({...relay,models:[KAYRA,ERATO]}).native,[])
})

test('missing and empty discovery keep all built-ins, and only warn for applicable protocols',()=>{
  const empty={...customEndpoint,models:[]}
  for(const endpoint of [customEndpoint,empty]){
    assert.deepEqual(modelDirectory(endpoint).groups.flatMap(g=>g.ids),[GLM,XIALONG,KAYRA,ERATO,EUTERPE,SIGURD])
    assert.equal(modelNotice(endpoint,ERATO),undefined)
    assert.equal(modelNotice(endpoint,'my-model'),undefined)
  }
  assert.equal(modelNotice(customEndpoint,GLM),undefined)
  assert.match(modelNotice(empty,GLM)!,/兼容接口未列出/)
  assert.match(modelNotice({...relay,protocol:'completions'},KAYRA)!,/固定使用 Completions/)
  assert.match(modelNotice({...relay,protocol:'native'},GLM)!,/固定使用原生/)
  assert.equal(modelNotice({...relay,protocol:'completions',models:[ERATO]},ERATO),undefined)
})

test('only direct official connections show subscription levels and Opus requirements',()=>{
  for(const tier of [0,1,2,3,undefined]){
    const custom={...relay,tier,subscriptionActive:false}
    assert.equal(officialTier(custom),undefined)
    for(const id of [GLM,XIALONG,KAYRA,ERATO]){
      assert.equal(needsOpus(custom,id),false)
      assert.equal(modelNotice(custom,id),undefined)
    }
  }
  const official={...defaultEndpoint,tier:2,models:[GLM]}
  assert.equal(officialTier(official),'Scroll')
  for(const id of [XIALONG,ERATO]){
    assert.match(modelNotice(official,id)!,/需要 Opus，当前为 Scroll/)
    assert.equal(modelNotice({...official,tier:3,models:relay.models},id),undefined)
  }
  assert.equal(modelNotice(official,KAYRA),undefined)
  assert.match(modelNotice({...official,subscriptionActive:false},ERATO)!,/订阅未激活/)
})

test('discarding stale discovery clears subscription and context data but preserves connection settings',()=>{
  const next=withoutDiscovery(relay)
  assert.equal(next.models,undefined)
  assert.equal(next.tier,undefined)
  assert.equal(next.subscriptionActive,undefined)
  assert.equal(next.quota,undefined)
  assert.equal(next.provider,'custom')
  assert.equal(next.nativeEncoding,'text')
})
