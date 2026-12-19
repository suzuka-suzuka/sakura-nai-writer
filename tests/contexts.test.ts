import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildContext, fitText, chatPrompt } from '../src/core/context'
import { KAYRA, preferences } from '../src/core/models'
import { activateLore, activeBiases, isDue, keyMatches, lastKeyword, parseEphemeral } from '../src/core/lore'
import { categoryEntry, direction, loreEntry, newBias, newCategory, placement } from '../src/core/story'
import { speechParts } from '../src/core/voice'
import { tokenizerFromBytes } from '../src/core/tokenizer'
import { exportLorebook, parseLorebook } from '../src/files/formats'
import { adventureInput } from '../src/core/adventure'
import type { Action, Direction, Vocabulary } from '../src/core/types'

const load=(name:Vocabulary)=>tokenizerFromBytes(readFileSync('public/tokenizers/'+name+'.bin'),name)
const tok=load('glm'),nerd=load('nerd')
const native=()=>direction({...preferences,model:KAYRA})
test('a negated cycle does not disable independent conditions and keyword matches',()=>{
  const s=native(),loop=loreEntry('循环','循环条目'),first=loreEntry('正常','持续可见'),second=loreEntry('连锁','关联保持生效')
  loop.conditions=[{type:'not',condition:{type:'lore',entryId:loop.id}}]
  first.conditions=[{type:'true'}]
  second.conditions=[{type:'lore',entryId:first.id}]
  s.lorebook.entries=[loop,first,second,loreEntry('正文','正常匹配',['海风'])]
  const report=plan(s,'海风吹过')
  assert.ok(report.warnings.some(x=>x.includes('循环依赖')))
  assert.doesNotMatch(report.text,/循环条目/)
  for(const fragment of ['持续可见','关联保持生效','正常匹配'])assert.ok(report.text.includes(fragment))
})
test('category defaults transfer to new entries without aliasing and survive a native file',()=>{
  const cat=newCategory('精灵')
  cat.defaultPlacement=placement({budgetPriority:1300,tokenBudget:230,insertionPosition:-3})
  cat.useCategoryDefaults=true
  const entry=categoryEntry(cat)
  assert.deepEqual(entry.contextConfig,cat.defaultPlacement)
  entry.contextConfig.tokenBudget=55
  assert.equal(cat.defaultPlacement.tokenBudget,230)
  const book=exportLorebook({categories:[cat],entries:[entry]},KAYRA)
  const {defaultPlacement,...nativeCategory}=book.categories[0]
  const imported=parseLorebook({...book,categories:[nativeCategory]})
  assert.deepEqual(categoryEntry(imported.categories[0]).contextConfig,defaultPlacement)
  assert.equal(imported.entries[0].contextConfig.tokenBudget,55)
})
test('speech groups short sentences, preserves Unicode and respects the request limit',()=>{
  const text='晚安🌸。月色真好！\n'+'𠮷'.repeat(340)+'☁️'
  const parts=speechParts(text)
  assert.ok(parts.length>1&&parts.every(s=>Array.from(s).length<=320))
  assert.equal(parts.join(''),text)
  assert.equal(speechParts('我来了。你呢？').length,1)
  assert.deepEqual(speechParts('   '),[])
})
function plan(s:Direction,text:string,budget=8192,step=0,action:Action={kind:'continue',from:text.length,to:text.length}){
  return buildContext({settings:s,action,step,text,budget},s.model===KAYRA?nerd:tok)
}
test('native insertion order, relative placement and correctly reserved output',()=>{
  const s=native(),text='第一行\n第二行\n第三行\n第四行\n第五行'
  s.memory='记忆'
  s.note='作者注'
  const e=loreEntry('条目','相对设定',['第四行'])
  e.keyRelative=true
  s.lorebook.entries=[e]
  const report=plan(s,text)
  assert.equal(report.text,'记忆\n第一行\n第二行\n第三行\n作者注\n相对设定\n第四行\n第五行')
  assert.equal(report.budget,8192-s.parameters.max_length)
  assert.equal(report.tokens,nerd.encode(report.text).length)
  assert.equal(report.items.find(r=>r.id===e.id)?.key,'第四行')
  e.contextConfig.insertionPosition=0
  assert.match(plan(s,text).text,/第四行\n相对设定\n第五行$/)
})
test('Chinese and emoji clipping respects hard caps, sentence boundaries and original text',()=>{
  const s=direction()
  const text='第一章\n'+('晚风🌸𠮷吹过树梢。\n'.repeat(430))+'结尾。'
  const report=plan(s,text,400)
  assert.ok(report.tokens<=340)
  assert.ok(report.text.endsWith('结尾。'))
  assert.ok(!report.text.includes('\uFFFD'))
  assert.ok(report.warnings.some(n=>n.includes('正文已按预算裁剪')))
  assert.equal(report.tokens,tok.encode(report.text).length)
  const raw='一只白鹿。明月高悬。回忆如潮。'
  const one=tok.encode('一只白鹿。').length
  assert.equal(fitText(raw,placement({suffix:'',maximumTrimType:'sentence'}),one,tok),'一只白鹿。')
  assert.equal(fitText(raw,placement({trimDirection:'doNotTrim'}),1,tok),'')
  assert.throws(()=>plan(s,text,55),/大于输出长度/)
  for(const t of [tok,nerd,load('llama')]){
    const sample='小舟𠮷🧵🌌🌕丁\n雪中狐🐺。'
    const positions=t.boundaries(t.encode(sample))
    assert.equal(positions[0],0)
    assert.equal(positions.at(-1),sample.length)
    for(const offset of positions)assert.doesNotMatch(sample.slice(0,offset),/[\ud800-\udbff]$/)
  }
})
test('memory, tags, chat roles, custom system and inline selection keep the subsequent text private',()=>{
  const s=direction()
  s.memory='背景';s.genre='科幻';s.tags='鸟';s.system='保持原风格';s.prefill='好的。'
  const text='前文。原选段。不能发送的下文。'
  const report=plan(s,text,1500,0,{kind:'expand',from:3,to:7})
  assert.ok(report.text.startsWith('[gMASK]<sop><|system|>\n保持原风格'))
  assert.match(report.text,/\[ Tags: 鸟; Genre: 科幻 \]\n背景/)
  assert.ok(report.text.includes('原选段。'))
  assert.ok(report.text.includes('前文。'))
  assert.ok(!report.text.includes('不能发送的下文'))
  assert.ok(report.text.endsWith('好的。\n'))
  const inline=plan(s,text,1500,0,{kind:'inline',from:3,to:3})
  assert.ok(inline.text.endsWith('前文。'))
  assert.ok(!inline.text.includes('原选段。'))
  s.mode='adventure'
  const turns=chatPrompt(s,'','出门。\n> 你环顾四周。\n远处传来琴声。','')
  assert.ok(turns.includes('<|user|>\n你环顾四周。/nothink<|assistant|>'))
  assert.ok(turns.endsWith('远处传来琴声。'))
})
test('activated subcontexts and hidden entries are redacted as units in the context viewer',()=>{
  const s=direction(),c=newCategory('人物')
  c.subcontext=true;c.header='档案'
  const person=loreEntry('君','不可展示的秘密',['夜'])
  person.category=c.id;person.hidden=true
  person.loreBiasGroups=[{...newBias(),bias:-.5,phrases:['雪']}]
  const b=loreEntry('白','白鹭一只',['夜'])
  b.category=c.id
  s.lorebook={entries:[person,b],categories:[c]}
  const report=plan(s,'月夜。')
  assert.ok(report.text.includes(person.text))
  assert.ok(!report.redacted?.includes(person.text))
  assert.ok(report.redacted?.includes('隐藏'))
  assert.ok(report.items.find(r=>r.id===c.id)?.hidden)
  assert.deepEqual(report.biases,[{name:'君',count:1,value:-.5}])
  c.enabled=false
  const inactive=plan(s,'月夜。')
  assert.deepEqual(inactive.active,[])
  assert.equal(inactive.redacted,undefined)
  assert.deepEqual(inactive.biases,[])
})
test('AND keys, regular expressions, cascading and negated dependencies are order independent',()=>{
  assert.ok(keyMatches('APPLE & Box','This box contains apples.'))
  assert.equal(lastKeyword('/foo/i','Foo Foo'),4)
  assert.ok(keyMatches('/^月.+星$/m','晴天\n月和星\n雨'))
  const s=direction()
  const c=loreEntry('云','树下有一条河。',['白鹿'])
  const b=loreEntry('河','河的另一边站着李明。',['河'])
  b.nonStoryActivatable=true
  const a=loreEntry('李明','李明有一只猫。',['李明'])
  a.nonStoryActivatable=true
  const d=loreEntry('空','没人。')
  d.conditions=[{type:'not',condition:{type:'lore',entryId:a.id}}]
  s.lorebook.entries=[d,a,b,c]
  const active=()=>activateLore(s,'白鹿在那里。',1,'').filter(e=>e.active).map(e=>e.entry.id).sort()
  assert.deepEqual(active(),[a.id,b.id,c.id].sort())
  s.lorebook.entries.reverse()
  assert.deepEqual(active(),[a.id,b.id,c.id].sort())
  c.enabled=false
  assert.deepEqual(active(),[d.id])
  c.enabled=true;c.keys=['/x[/i']
  assert.ok(activateLore(s,'测试',0,'').some(r=>r.reason==='正则表达式无效'))
})
test('native condition trees support string tests, variable arithmetic, random stability and re-export',()=>{
  const s=direction()
  const book=parseLorebook({entries:[{displayName:'示例',text:'设定',keys:['月光'],advancedConditions:[
    {type:'and',children:[
      {type:'not',condition:{type:'storymode',mode:'adventure'}},
      {type:'or',children:[{type:'key',key:'冰海',in:['an'],range:0},{type:'key',key:'冰岛',range:10,in:['story']}]},
      {type:'equation',terms:[{value:'currentStep'},{operator:'%',value:3}],comparison:'=',target:2},
      {type:'string',comparison:'endswith',left:'memoryText',right:'鹿'},
      {type:'random',chance:60},
    ]},
  ]}]})
  s.lorebook=book;s.note='冰海';s.memory='白鹿'
  let calls=0
  const check=(step:number,text='正文')=>activateLore(s,text,step,'',()=>{calls++;return .5})[0].active
  assert.equal(check(5),true);assert.equal(calls,1)
  assert.equal(check(3),false)
  assert.equal(check(3,'月光'),true)
  const e=book.entries[0]
  e.requireConditions=true
  assert.equal(check(3,'月光'),false)
  assert.equal(check(5),false)
  assert.equal(check(5,'月光'),true)
  const exported=exportLorebook(book,s.model)
  const native=exported.entries.map(({displayName,text,keys,advancedConditions})=>({displayName,text,keys,advancedConditions}))
  s.lorebook=parseLorebook({entries:native})
  assert.equal(check(5),false)
  assert.equal(check(5,'月光'),true)
  assert.equal(check(3,'月光'),false)
})
test('active and inactive bias groups plus absolute and relative timed context',()=>{
  const s=native(),e=loreEntry('风','北风。',['风'])
  e.loreBiasGroups=[{...newBias(),whenInactive:true,phrases:['风']}]
  s.lorebook.entries.push(e)
  assert.equal(activeBiases(s,[]).length,1)
  assert.equal(activeBiases(s,[e.id]).length,0)
  const a=parseEphemeral('{+5r~2,-2:钟声。}',2)
  assert.deepEqual([2,6,7,8,9,10,12,13,14].map(v=>isDue(a,v)),[false,false,true,true,false,false,true,true,false])
  const b=parseEphemeral('{!5+1~2,0:天晴。}',10)
  assert.deepEqual([4,5,6,7,8].map(v=>isDue(b,v)),[true,true,false,false,true])
  const c=parseEphemeral('{-1:直到永远}',8)
  assert.equal(c.startingStep,8)
  assert.equal(c.contextConfig.insertionPosition,-1)
  s.ephemeral=[a]
  assert.ok(!plan(s,'正文',8192,6).text.includes('钟声'))
  assert.ok(plan(s,'正文',8192,7).text.includes('钟声'))
  assert.throws(()=>parseEphemeral('文字',0))
})
test('adventure handles shortcuts, English and Chinese dialogue, wildcards, instructions and literal text',()=>{
  assert.equal(adventureInput('n','do','白鹿'),'> 你向北走。')
  assert.equal(adventureInput('i','do','The book'),'> You check your inventory.')
  assert.equal(adventureInput('!Look!','say'),'> Look!')
  assert.equal(adventureInput('“你是谁？”','do'),'> 你问：“你是谁？”')
  assert.equal(adventureInput('hello','say'),'> You say "Hello."')
  assert.equal(adventureInput('打开门*','do'),'> 你打开门')
  assert.equal(adventureInput('听，','say'),'> 你说：“听，')
  assert.equal(adventureInput('详细描述','instruct'),'{ 详细描述 }')
})
