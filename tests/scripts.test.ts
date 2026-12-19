import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core'
import RELEASE from '@jitl/quickjs-wasmfile-release-sync'
import { makeVM } from '../src/scripts/vm'
import { exampleScript, parseScript, type UserScript } from '../src/scripts/model'
import { applyScriptText, messagesFromPrompt, promptFromMessages, scriptData, validatedData } from '../src/scripts/bridge'
import { parseStory, scenarioFile, storyFile } from '../src/files/formats'
import { createStory } from '../src/core/story'
import { chatPrompt } from '../src/core/context'
import { plain, undo } from '../src/core/manuscript'

const module=await newQuickJSWASMModuleFromVariant(RELEASE)
const guest=readFileSync(new URL('../src/scripts/guest.txt',import.meta.url),'utf8')
const story=createStory('旅途','窗外🌱\n有风')
const data=scriptData(story,{from:0,to:2})
const manual=(item:UserScript)=>({type:'manual' as const,item,dryRun:true,data})

test('an isolated TypeScript script can preview an append, be applied once and undone',()=>{
  const vm=makeVM(module,guest)
  try{
    const result=vm.run(manual(exampleScript(false)))
    const next=validatedData(data,result)
    assert.equal(next.text,'窗外🌱\n有风\n⁂')
    assert.equal(plain(story.doc.runs),'窗外🌱\n有风')
    const doc=applyScriptText(story.doc,next.text,'示例')
    assert.equal(plain(doc.runs),next.text)
    assert.equal(doc.runs[0].origin,'prompt')
    assert.equal(plain(undo(doc).runs),data.text)
    assert.match(result.log.join(''),/插入/)
  }finally{vm.dispose()}
})

test('guest only has local manuscript data and a private store, no DOM, network or host bindings',()=>{
  const vm=makeVM(module,guest)
  try{
    const result=vm.run(manual(parseScript(`
      const env = [typeof fetch,typeof XMLHttpRequest,typeof WebSocket,typeof postMessage,typeof document,typeof window,typeof localStorage,typeof process,typeof require,typeof indexedDB]
      await api.v1.storage.set('env', env)
      const ids=await api.v1.document.scan((id,section)=>id)
      await api.v1.document.updateParagraphs([{sectionId:ids[1],section:{text:'细雨'}}])
      await api.v1.memory.set(await api.v1.document.textFromSelection())
      const id = await api.v1.lorebook.createEntry({displayName:'车窗',keys:['窗']})
      await api.v1.lorebook.updateEntry(id,{text:'细雨打在窗上'})
    `)))
    assert.deepEqual(result.storage.env,Array(10).fill('undefined'))
    const next=validatedData(data,result)
    assert.equal(next.memory,'窗外')
    assert.equal(next.text,'窗外🌱\n细雨')
    assert.equal(next.lorebook.entries[0].text,'细雨打在窗上')
    assert.equal(story.settings.lorebook.entries.length,0)
  }finally{vm.dispose()}
})

test('guest interrupt and unresolved promise handling are bounded',()=>{
  for(const [source,pattern] of [['while(true){}',/超时/],['await new Promise(()=>{})',/未能完成/]] as const){
    const vm=makeVM(module,guest,80)
    try{assert.throws(()=>vm.run(manual(parseScript(source))),pattern)}finally{vm.dispose()}
  }
})

test('script hooks retain local state, modify context and final response without editing the manuscript',()=>{
  const vm=makeVM(module,guest)
  const item=exampleScript(true)
  item.script.code+=`
    let value=''
    api.v1.hooks.register('onContextBuilt',({messages})=>{
      value='雨'
      messages[0].content='行文清新'
      return {messages}
    })
    api.v1.hooks.register('onResponse',({text})=>({text:text.map(t=>t+value)}))
    api.v1.hooks.register('onGenerationEnd',async()=>{await api.v1.storage.set('last',value)})
  `
  try{
    const result=vm.run({type:'before',item,data,dryRun:false})
    assert.equal(validatedData(data,result).note,item.config.style)
    assert.equal(data.note,'')
    const prompt=chatPrompt(story.settings,'正文之前','你好\n{ 再会 }\n晚安','')
    const messages=messagesFromPrompt(prompt)
    assert.equal(promptFromMessages(messages),prompt)
    const updated=vm.run({type:'context',messages,dryRun:false})
    assert.match(promptFromMessages(updated.messages!),/行文清新/)
    const after=vm.run({type:'after',text:'风'})
    assert.equal(after.text,'风雨')
    assert.equal(after.storage.last,'雨')
  }finally{vm.dispose()}
})

test('import cannot enable scripts, grant permissions, or leak private storage into a scenario',()=>{
  const script=exampleScript(true)
  script.storage={times:4}
  script.permissions=['all']
  script.isEnabled=true
  const source={...story,scripts:[script]}
  const raw=storyFile(source)
  raw.content.userScripts[0].isEnabled=true
  const parsed=parseStory(raw)
  assert.match(parsed.warning!,/停用/)
  const imported=parsed.story.scripts![0]
  assert.equal(imported.isEnabled,false)
  assert.deepEqual(imported.permissions,[])
  assert.equal(imported.storage.times,4)
  assert.notEqual(imported.containerId,script.containerId)
  assert.deepEqual(parseStory(scenarioFile(source)).story.scripts![0].storage,{})
})
