import test from 'node:test'
import assert from 'node:assert/strict'
import { zipSync, strToU8, unzipSync } from 'fflate'
import { examples } from '../src/core/examples'
import { preferences, defaultPreset, ERATO, switchModel } from '../src/core/models'
import { change, coalesce, commit, createDoc, format, jump, length, plain, probabilityRanges, prune, redo, replace, run, storyStep, styles, trimBranches, undo } from '../src/core/manuscript'
import { createStory, loreEntry, newBias, newCategory, replacePlaceholders, summary } from '../src/core/story'
import { parseEphemeral } from '../src/core/lore'
import { base64ToBytes, characterCount, uid } from '../src/core/utils'
import { exportBias, exportLorebook, exportPreset, findPlaceholders, mergeBooks, parseBias, parseLorebook, parsePreset, parseStory, scenarioFile, storyFile } from '../src/files/formats'
import { packDocument, unpackDocument } from '../src/files/document'
import { exportBadWords, parseBadWords } from '../src/files/formats'
import { backupZip, embedBook, extractBook, parseBackup, parseTextFile } from '../src/files/archive'
import { markdown, wrapParagraph } from '../src/files/print'

const cloned=<T>(obj:T):T=>JSON.parse(JSON.stringify(obj))
test('incremental native history preserves arbitrary paragraph insertions, formatting, deletion and branching',()=>{
  let seed=128
  const rand=(n:number)=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n
  let doc=createDoc('一\n\n二\n三\n四\n尾页\n')
  const versions=[doc]
  const words=['\n\n','甲','乙\n丙','\n','123','天地玄黄','','\n月光\n']
  for(let n=1;n<=130;n++){
    if(n%11===0)doc=jump(doc,versions[rand(versions.length)].current)
    const size=length(doc.runs)
    const from=n%3===0?size:rand(size+1),to=Math.min(size,from+rand(5))
    doc=replace(doc,{from,to},run(words[rand(words.length)],n%3===0?'ai':'user',rand(8)),{kind:'edit',label:String(n),at:100000+n})
    versions.push(doc)
  }
  const result=unpackDocument(packDocument(doc))
  assert.equal(result.warning,undefined)
  const native=result.doc
  const byTime=new Map(Object.values(native.nodes).map(v=>[v.at,v.id]))
  for(let n=1;n<versions.length;n++){
    const restored=jump(native,byTime.get(100000+n)!)
    assert.equal(plain(restored.runs),plain(versions[n].runs),'version '+n)
    const style=(runs:typeof doc.runs)=>runs.flatMap(r=>Array.from(r.text.replace(/\n/g,''),c=>[c,r.style,r.origin]))
    assert.deepEqual(style(restored.runs),style(versions[n].runs),'styles '+n)
  }
})
test('malformed local history cannot override the readable native manuscript',()=>{
  for(const modify of [
    (s:ReturnType<typeof createStory>)=>{s.doc.nodes[s.doc.current].preferred='deadbeef'},
    (s:ReturnType<typeof createStory>)=>{s.doc.nodes[s.doc.current].parent=s.doc.current},
    (s:ReturnType<typeof createStory>)=>{s.doc.runs[0].style=12345},
    (s:ReturnType<typeof createStory>)=>{s.doc.current='constructor'},
    (s:ReturnType<typeof createStory>)=>{s.doc.nodes.bee={...s.doc.nodes[s.doc.current],id:'bee'}},
  ]){
    const s=createStory('校验','原稿')
    const file=storyFile(s)
    modify(s)
    const imported=parseStory(cloned(file)).story
    assert.equal(plain(imported.doc.runs),'原稿')
    assert.equal(imported.doc.runs[0].style,0)
    assert.notEqual(imported.doc.current,s.doc.current)
  }
})
function branch(){
  const s=createStory('夏风','纸窗上有一只蝴蝶。\n')
  s.settings=structuredClone(s.settings)
  const at=length(s.doc.runs)
  const operation={kind:'continue' as const,from:at,to:at}
  const generated={kind:'generation' as const,label:'续写',operation,model:s.settings.model}
  const first=replace(s.doc,operation,run('它飞走了。🌾','ai'),generated)
  const other=replace(undo(first),operation,run('它又回来了。','ai'),generated)
  const edited=replace(other,{from:at,to:at+1},run('蝴蝶','edit'),{kind:'edit',label:'修改指代'})
  s.doc=format(edited,{from:at,to:at+2},styles.italic|styles.bold)
  return {story:s,at,first,other}
}
test('undo, redo, multi-change transactions, pruning and alternatives preserve both branches',()=>{
  const {story,other,first,at}=branch()
  assert.equal(storyStep(story.doc),1)
  const base=jump(story.doc,first.current)
  assert.deepEqual(base.runs,first.runs)
  assert.equal(redo(undo(base)).current,first.current)
  assert.equal(jump(base,other.current).runs.at(-1)?.text,'它又回来了。')
  assert.equal(prune(base,base.current),base)
  assert.equal(Object.keys(prune(base,other.current).nodes).length,2)
  assert.equal(Object.keys(trimBranches(story.doc).nodes).length,4)
  const doc=commit(base,[change(base.runs,at,at+1,run('他')),change(base.runs,0,1,run('玻璃'))],{kind:'edit',label:'替换全部'})
  assert.deepEqual(undo(doc).runs,base.runs)
  const ranges=probabilityRanges(first,{node:first.current,probabilities:['它','飞','失','走'].map(text=>({text,probability:.4,alternatives:[]}))})
  assert.equal(ranges.size,2)
  assert.deepEqual(ranges.get(1),{from:at+1,to:at+2})
})
test('Editor V2 MessagePack restores formatted prose and navigable branches without app metadata',()=>{
  const {story}=branch()
  const file=storyFile(story)
  const external=parseStory(cloned({metadata:file.metadata,content:file.content}))
  assert.equal(external.warning,undefined)
  const doc=external.story.doc
  assert.equal(plain(doc.runs),plain(story.doc.runs))
  assert.equal(doc.runs.some(r=>r.origin==='edit'&&r.style===3&&r.text==='蝴蝶'),true)
  const alt=Object.values(doc.nodes).find(v=>v.changes.some(c=>plain(c.after).includes('飞走')))
  assert.ok(alt)
  assert.ok(plain(jump(doc,alt.id).runs).endsWith('它飞走了。🌾'))
  assert.equal(plain(redo(undo(doc)).runs),plain(doc.runs))
  for(const text of ['','\n','z\n\n\n hi\n','中文🦢\n𠮷🦢\tX','\n🔮']){
    const decoded=unpackDocument(packDocument(createDoc(text)))
    assert.equal(decoded.warning,undefined)
    assert.equal(plain(decoded.doc.runs),text)
  }
})
test('GLM and Xialong prompts in native files and individual context sizes survive a model round trip',()=>{
  const raw=storyFile(createStory('独立提示词'))
  raw.content.messageSettings.systemPrompts={'glm-4-6':'雨天','xialong-v1':'晴天'}
  raw.content.messageSettings.prefills={'glm-4-6':'一阵风','xialong-v1':'阳光'}
  const story=parseStory(cloned(raw)).story
  story.settings.contextSize=14903
  story.settings=switchModel(story.settings,'xialong-v1',[],'independent')
  assert.equal(story.settings.system,'晴天')
  assert.equal(story.settings.prefill,'阳光')
  assert.equal(story.settings.contextSize,0)
  story.settings.system='白雪'
  story.settings.contextSize=12000
  const exported=storyFile(story)
  assert.deepEqual(exported.content.messageSettings.systemPrompts,{'glm-4-6':'雨天','xialong-v1':'白雪'})
  const current=parseStory(cloned(exported)).story
  const glm=switchModel(current.settings,'glm-4-6',[],'independent')
  assert.equal(glm.system,'雨天')
  assert.equal(glm.prefill,'一阵风')
  assert.equal(glm.contextSize,14903)
  assert.equal(switchModel(glm,'xialong-v1',[],'independent').contextSize,12000)
})
test('complete .story round trip retains presets, author fields, placements, biases, schedules and exact deltas',()=>{
  const {story}=branch()
  story.settings=switchModel(story.settings,ERATO)
  story.cover='train'
  story.titles=['曾经的名字']
  story.doc.nodes[story.doc.current].bookmark='等待'
  const s=story.settings
  s.mode='adventure'
  s.contextSize=5000
  s.system='以中文作答'
  s.prefill='从前'
  s.author='风铃';s.work='回声';s.tags='伪纪实，冒险';s.genre='幻想'
  s.memory='某年某月';s.note='不剧透'
  s.parameters.temperature=1.42
  s.placement.story.insertionPosition=-2
  s.bias=[{...newBias(),bias:1.2,phrases:['{ 海浪}','松叶','[123,456]']}]
  s.stop=['***','\\n','[11,12]']
  s.ban=['{a}','books']
  s.banEnabled=false
  s.banGroups=[{id:'one',phrases:['[10,12]','海边'],enabled:true},{id:'two',phrases:['{ 海洋}'],enabled:false}]
  s.disabledStops=['暂停']
  assert.equal(storyFile(story).content.eosSequences.length,s.stop.length)
  s.ephemeral=[parseEphemeral('{+2~4,-4:远处传来鸟声。}',5)]
  s.lorebook=examples()[0].settings.lorebook
  const imported=parseStory(cloned(storyFile(story))).story
  assert.deepEqual(cloned(imported.doc),cloned(story.doc))
  assert.notEqual(imported.id,story.id)
  assert.deepEqual(imported.titles,story.titles)
  assert.deepEqual(cloned(imported.settings),cloned(s))
  assert.equal(imported.cover,story.cover)
  assert.equal(imported.revision,0)
})
test('placeholders split across styles inherit the first style, keeping surrounding runs and Unicode intact',()=>{
  const sample=createStory()
  sample.doc=createDoc([...run('花　$','prompt',1),...run('{名字','user',4),...run('} 💡','ai',2)])
  const ready=replacePlaceholders(sample,{名字:'早春🌸'})
  assert.deepEqual(ready.doc.runs,[...run('花　早春🌸','prompt',1),...run(' 💡','ai',2)])
  assert.equal(characterCount(plain(ready.doc.runs)),5)
  assert.equal(characterCount(' \n\t💠🐈\u00a0a\ud800X\udc00'),6)
})
test('scenario prompts replace placeholders in metadata, settings and lore without leaking history',()=>{
  const {story:s}=branch()
  const token='$'+'{名字}'
  s.title=token+' 的夏天'
  s.doc=createDoc(token+' 拿起了一片叶子。')
  s.settings.memory='主人公是 '+token
  s.settings.note='称呼 '+token
  s.settings.lorebook.entries=[loreEntry(token,token+' 爱夏天。',[token])]
  const fields=findPlaceholders(s)
  assert.equal(fields.length,1)
  fields[0].description='输入角色名称'
  fields[0].defaultValue='未央'
  const data=scenarioFile(s,fields)
  assert.equal('doc' in data,false)
  const parsed=parseStory(cloned(data))
  assert.deepEqual(parsed.placeholders,fields)
  const ready=replacePlaceholders(parsed.story,{'名字':'雨时'})
  assert.equal(ready.title,'雨时 的夏天')
  assert.equal(ready.settings.lorebook.entries[0].keys[0],'雨时')
  assert.equal(plain(ready.doc.runs),'雨时 拿起了一片叶子。')
  assert.deepEqual(findPlaceholders(ready),[])
})
test('PNG contains a recoverable lorebook, merge translates IDs and references',()=>{
  const a=loreEntry('港口','停泊的小船',['海']),b=loreEntry('岛','常年下雨')
  const c=newCategory('场景')
  c.subcontext=true;c.header='地点'
  a.category=c.id
  b.conditions=[{type:'and',children:[{type:'lore',entryId:a.id}]}]
  a.loreBiasGroups=[{...newBias(),phrases:['风浪'],whenInactive:true}]
  const input={entries:[a,b],categories:[c]}
  const png=base64ToBytes('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X+ioAAAAASUVORK5CYII=')
  const added=embedBook(png,exportLorebook(input,ERATO))
  assert.throws(()=>extractBook(png))
  const restored=parseLorebook(extractBook(added))
  assert.deepEqual(restored,input)
  const twice=embedBook(added,exportLorebook(input,ERATO))
  assert.equal(twice.length,added.length)
  const combined=mergeBooks(input,restored)
  assert.notEqual(combined.entries[2].id,a.id)
  assert.deepEqual(combined.entries[3].conditions,[{type:'and',children:[{type:'lore',entryId:combined.entries[2].id}]}])
  assert.equal(combined.entries[2].category,combined.categories[1].id)
  assert.throws(()=>extractBook(added.slice(0,-80)))
})
test('native badword groups and older ID lists are preserved without enabling dormant words',()=>{
  const s=createStory().settings
  s.ban=['{ foo}']
  s.banGroups=parseBadWords({bad_words_ids:[[12,83],[90]]})
  s.banGroups[0].enabled=false
  assert.equal(s.banGroups[0].phrases[0],'[12,83]')
  const file=exportBadWords(s)
  assert.deepEqual(file.bannedSequenceGroups[0].sequences,[{sequence:' foo',type:0}])
  assert.equal(file.bannedSequenceGroups[1].enabled,false)
  assert.deepEqual(parseBadWords(cloned(file)).slice(1),s.banGroups)
  assert.throws(()=>parseBadWords({bad_words_ids:[[3,-1]]}),/Token ID/)
})
test('bias and preset files are independent of story settings and use bounded values',()=>{
  const groups=[{...newBias(),phrases:['{ smile}','光','[1,2]'],bias:.5}]
  assert.deepEqual(parseBias(cloned(exportBias(groups,ERATO))),groups)
  const preset=defaultPreset(ERATO)
  const file=cloned(exportPreset(preset))
  assert.deepEqual(parsePreset(file,'custom').parameters,preset.parameters)
  file.parameters.temperature=123
  assert.equal(parsePreset(file,'custom').parameters.temperature,5)
  assert.throws(()=>parsePreset({random:true},ERATO))
  assert.throws(()=>parseLorebook({empty:true}))
})
test('library backup rekeys shelves, presets and stories, keeps trash, skips unrecognized files',()=>{
  const stories=examples(),shelf={id:uid(),name:'书架',parent:''},child={id:uid(),name:'小说',parent:shelf.id}
  const p={...defaultPreset(preferences.model),id:uid()}
  stories[0].shelf=child.id
  stories[0].settings.preset=p.id
  stories[2].settings.preset=''
  stories[2].settings.basePreset=p.id
  stories[2].settings.modelPresets[p.model]={preset:'',basePreset:p.id,parameters:p.parameters}
  stories[1].deleted=123456
  const before=stories.map(summary)
  const bytes=backupZip(stories,{stories:before,presets:[p],shelves:[shelf,child]})
  const library=parseBackup(bytes)
  assert.equal(library.stories.length,3)
  assert.notEqual(library.shelves[0].id,shelf.id)
  assert.equal(library.shelves[1].parent,library.shelves[0].id)
  assert.equal(library.stories[0].shelf,library.shelves[1].id)
  assert.equal(library.stories[0].settings.preset,library.presets[0].id)
  assert.equal(library.stories[2].settings.preset,'')
  assert.equal(library.stories[2].settings.basePreset,library.presets[0].id)
  assert.equal(library.stories[2].settings.modelPresets[p.model].basePreset,library.presets[0].id)
  assert.equal(library.stories[1].deleted,123456)
  assert.deepEqual(library.warnings,[])
  const all=unzipSync(bytes)
  assert.equal(Object.keys(all).length,4)
  const mixed=parseBackup(zipSync({...all,'bad.story':strToU8('not a story')}))
  assert.equal(mixed.warnings.length,1)
  assert.throws(()=>parseBackup(zipSync({'x.json':strToU8('{}')})))
})
test('legacy fragments, text BOM and printable lines are preserved',()=>{
  const doc=parseStory({story:{fragments:[{origin:'user',data:'a'},{origin:'ai',data:'b'}]}}).story.doc
  assert.deepEqual(doc.runs,coalesce([...run('a','user'),...run('b','ai')]))
  const imported=parseTextFile('\uFEFFfirst\r\nlast','dir/example.txt').story
  assert.equal(imported.title,'example')
  assert.equal(plain(imported.doc.runs),'first\nlast')
  const paragraph='天快亮了，蓝色的花。🌸🌊👨‍👩‍👦“Hello world!”'
  for(const width of [1,2,5,7,11,18]){
    const lines=wrapParagraph(paragraph,width,()=>1)
    assert.equal(lines.join(''),paragraph)
    assert.ok(lines.some(line=>line.includes('👨‍👩‍👦')))
  }
  assert.equal(markdown([...run('a '),...run('文字\n文字','user',1)]),'a **文字**\n**文字**')
})
