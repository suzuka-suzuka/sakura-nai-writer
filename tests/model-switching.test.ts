import test from 'node:test'
import assert from 'node:assert/strict'
import { availableSamplers, defaultEndpoint, defaultPreset, editDirection, ERATO, EUTERPE, GLM, inputLimit, KAYRA, models, preferences, presetsFor, switchModel, XIALONG } from '../src/core/models'
import { createStory, direction, loreEntry, newBias, replacePlaceholders } from '../src/core/story'
import { parsePreset, parseStory, scenarioFile, storyFile } from '../src/files/formats'
import { backupZip, parseBackup } from '../src/files/archive'
import type { Direction, Sampling } from '../src/core/types'

const custom=(model:string,id='rp')=>parsePreset({model,name:id,parameters:{max_length:128,temperature:.87,top_k:180}},model)
const modify=(s:Direction,patch:Partial<Sampling>)=>editDirection(s,{
  parameters:{...s.parameters,...patch},preset:'',basePreset:s.preset||s.basePreset,
})
const roundTrip=<T>(value:T):T=>JSON.parse(JSON.stringify(value))

test('smart switches keep RP direction and lengths but recall the sampling of each model',()=>{
  assert.equal(preferences.modelSwitchStrategy,'smart')
  const x=modify(direction({...preferences,model:XIALONG}),{max_length:128,temperature:.87,top_k:180,repetition_penalty_presence:.15})
  Object.assign(x,{system:'只扮演林晚',prefill:'林晚：',contextSize:16000,mode:'adventure',memory:'雨夜',note:'用第一人称',
    stop:['我：'],disabledStops:['尾声'],ban:['[42]'],bias:[newBias()],banGroups:[{id:'1',enabled:true,phrases:['[65]']}]})
  x.lorebook.entries.push(loreEntry('林晚','唱片店店员',['林晚']))
  const before=structuredClone(x)
  const g=switchModel(x,GLM)
  assert.equal(switchModel(x,XIALONG),x)
  assert.deepEqual(x,before)
  for(const key of ['system','prefill','contextSize','mode','memory','note','stop','disabledStops','ban','bias','banGroups','lorebook'] as const)
    assert.deepEqual(g[key],x[key])
  assert.equal(g.parameters.max_length,128)
  assert.equal(g.parameters.top_k,40)
  assert.equal(g.parameters.temperature,1)
  assert.equal(g.parameters.repetition_penalty_presence,0)
  assert.equal(g.preset,'')
  assert.equal(g.basePreset,defaultPreset(GLM).id)
  const tuned=modify(g,{temperature:.93,top_k:80,max_length:175})
  const k=switchModel(tuned,KAYRA)
  assert.equal(inputLimit(k,defaultEndpoint),8192)
  assert.equal(k.parameters.max_length,175)
  assert.equal(k.parameters.temperature,1.35)
  const back=switchModel(k,XIALONG)
  assert.equal(inputLimit(back,defaultEndpoint),16000)
  assert.equal(back.system,x.system)
  assert.deepEqual(back.parameters,{...x.parameters,max_length:175})
  const again=switchModel(back,GLM)
  assert.deepEqual(again.parameters,tuned.parameters)
  assert.equal(defaultPreset(GLM).parameters.max_length,60)
})

test('visiting existing profiles leaves their prompts and limits recoverable through story and scenario exports',()=>{
  for(const exportFile of [storyFile,scenarioFile]){
    const story=createStory('双人对话')
    const g=editDirection(story.settings,{system:'原人物 ${姓名}',prefill:'甲',contextSize:14111})
    const x=modify(editDirection(switchModel(g,XIALONG,[],'independent'),{
      system:'另一个角色',prefill:'乙',contextSize:32000,
    }),{max_length:140,temperature:.92})
    const shared=switchModel(x,GLM)
    assert.equal(shared.system,'另一个角色')
    assert.equal(shared.prefill,'乙')
    story.settings=modify(shared,{temperature:1.23})
    const file=roundTrip(exportFile(story))
    const imported=parseStory(file)
    assert.ok(imported.placeholders.some(p=>p.key==='姓名')||'content' in file)
    const restored=replacePlaceholders(imported.story,{姓名:'小云'}).settings
    assert.equal(restored.contextSize,32000)
    assert.equal(restored.system,'另一个角色')
    const independent=switchModel(switchModel(restored,XIALONG,[],'independent'),GLM,[],'independent')
    assert.equal(independent.system,'原人物 小云')
    assert.equal(independent.prefill,'甲')
    assert.equal(independent.contextSize,14111)
    assert.equal(independent.parameters.max_length,60)
    assert.equal(independent.parameters.temperature,1.23)
  }
})

test('keep copies supported fields and order, protects target settings, and saves intentional edits',()=>{
  const k=modify(direction({...preferences,model:KAYRA}),{
    temperature:.75,top_p:.76,top_k:170,tail_free_sampling:.83,repetition_penalty:2.2,cfg_scale:2.5,cfg_uc:'限定 Kayra',
    repetition_penalty_frequency:.35,repetition_penalty_presence:.7,mirostat_lr:.19,
  })
  k.dynamicPenaltyRange=true
  k.prefix='special_proseaugmenter'
  k.parameters.order.reverse()
  const e=switchModel(k,ERATO,[],'keep')
  assert.equal(e.prefix,'vanilla')
  assert.equal(e.dynamicPenaltyRange,true)
  for(const key of ['temperature','top_p','top_k','repetition_penalty','repetition_penalty_frequency','repetition_penalty_presence','mirostat_lr','tail_free_sampling'] as const)
    assert.equal(e.parameters[key],k.parameters[key])
  assert.equal(e.parameters.cfg_uc,'')
  assert.equal(e.parameters.cfg_scale,1)
  assert.equal(e.parameters.math1_quad,defaultPreset(ERATO).parameters.math1_quad)
  const common=availableSamplers(KAYRA).filter(id=>availableSamplers(ERATO).includes(id))
  assert.deepEqual(e.parameters.order.filter(o=>common.includes(o.id)),k.parameters.order.filter(o=>common.includes(o.id)))
  const c=switchModel(k,'clio-v1',[],'keep')
  assert.equal(c.prefix,'special_proseaugmenter')
  assert.equal(c.parameters.cfg_uc,'限定 Kayra')
  const g=switchModel(k,GLM,[],'keep')
  assert.equal(g.parameters.repetition_penalty,1)
  assert.equal(g.parameters.repetition_penalty_frequency,.35)
  assert.equal(g.parameters.repetition_penalty_presence,.7)
  assert.equal(g.parameters.cfg_uc,'')
  assert.equal(g.dynamicPenaltyRange,false)
  const back=switchModel(modify(g,{top_k:79}),KAYRA,[],'smart')
  assert.deepEqual(back.parameters,k.parameters)
  assert.equal(back.prefix,k.prefix)
  const independent=switchModel(back,GLM,[],'independent')
  assert.equal(independent.parameters.top_k,79)
  assert.equal(independent.parameters.temperature,1)
  assert.equal(independent.parameters.repetition_penalty_presence,0)
})

test('only personal GLM and Xialong presets are shared, including reset and rekeying in a library backup',()=>{
  for(const [from,to] of [[GLM,XIALONG],[XIALONG,GLM]]){
    const p=custom(from),user=[p,custom(KAYRA),custom('glm-other')]
    assert.equal(defaultPreset(to,p.id,user),p)
    assert.deepEqual(presetsFor(to,user).map(item=>item.id),[defaultPreset(to).id,p.id])
    assert.ok(!presetsFor(ERATO,user).some(item=>item.id===p.id))
    assert.ok(!presetsFor('glm-other',user).some(item=>item.id===p.id))
    const story=createStory('预设','',{...preferences,model:from,defaultPreset:p.id},user)
    const held=switchModel(story.settings,to,user,'keep')
    assert.equal(held.preset,p.id)
    assert.deepEqual(held.parameters,p.parameters)
    const changed=modify(held,{temperature:1.07})
    assert.equal(changed.basePreset,p.id)
    assert.equal(defaultPreset(to,changed.basePreset,user),p)
    assert.equal(p.parameters.temperature,.87)
    story.settings=changed
    const copy=parseBackup(backupZip([story],{presets:user,stories:[],shelves:[]}))
    const s=copy.stories[0].settings
    assert.notEqual(s.basePreset,p.id)
    assert.equal(s.basePreset,copy.presets[0].id)
    assert.equal(s.modelPresets[from].preset,s.basePreset)
    assert.equal(defaultPreset(s.model,s.basePreset,copy.presets).parameters.temperature,.87)
  }
})

test('all model pairs keep one slot per sampler, and switching never mutates the source',()=>{
  for(const {id:from} of [...models,{id:'clio-v1'},{id:'my/custom'}]){
    const source=direction({...preferences,model:from})
    source.parameters.order.reverse()
    source.parameters.max_length=880
    source.contextSize=20000
    const before=structuredClone(source)
    for(const {id:to} of models)for(const mode of ['smart','keep','independent'] as const){
      const next=switchModel(source,to,[],mode)
      assert.equal(next.model,to)
      assert.equal(new Set(next.parameters.order.map(o=>o.id)).size,before.parameters.order.length)
      assert.equal(next.parameters.order.length,before.parameters.order.length)
      assert.ok(next.parameters.min_length<=next.parameters.max_length)
      assert.deepEqual(source,before)
    }
  }
  const legacy=switchModel(direction(),EUTERPE)
  assert.equal(inputLimit(legacy,defaultEndpoint),2048)
})
