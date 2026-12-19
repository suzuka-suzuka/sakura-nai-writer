import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { defaultEndpoint, GLM, ERATO, KAYRA, preferences, switchModel, XIALONG, vocabulary } from '../src/core/models'
import { prepare } from '../src/core/request'
import { baseUrl, cleanKey } from '../src/core/endpoint'
import { direction, newBias } from '../src/core/story'
import { generate, interpret, request } from '../src/core/transport'
import { packTokens, tokenizerFromBytes, unpackTokens } from '../src/core/tokenizer'
import type { ContextInput, Endpoint, Vocabulary } from '../src/core/types'

const load=(name:Vocabulary)=>tokenizerFromBytes(readFileSync('public/tokenizers/'+name+'.bin'),name)
const tokenizers={nerd:load('nerd'),glm:load('glm'),llama:load('llama'),gpt2:load('gpt2'),genji:load('genji'),pile:load('pile'),clio:load('clio')}
function example(model:string) {
  const settings=direction({...preferences,model})
  const text='海上列车到站时，月亮还没升起。'
  return {settings,text,step:0,action:{kind:'continue',from:text.length,to:text.length}} satisfies ContextInput
}
const fake={...defaultEndpoint,key:'local-test-token',provider:'custom',nativeEncoding:'text',url:'http://localhost:5145'} satisfies Endpoint
test('switched requests enforce temporary limits without leaking chat prompts or erasing stored preferences',()=>{
  const input=example(XIALONG)
  Object.assign(input.settings,{contextSize:16000,system:'请只扮演林晚',prefill:'林晚抬起头',stop:['我：'],ban:['[12,34]','[56]']})
  Object.assign(input.settings.parameters,{max_length:880,min_length:610})
  const native=switchModel(input.settings,KAYRA)
  const plan=prepare({...input,settings:native},defaultEndpoint,preferences,tokenizers.nerd)
  const params=plan.body.parameters as Record<string,unknown>
  assert.equal(params.max_length,500)
  assert.equal(params.min_length,500)
  assert.equal(plan.context.budget,8192-500)
  assert.doesNotMatch(plan.context.text,/林晚/)
  assert.deepEqual(params.bad_words_ids,[[12,34],[56]])
  assert.ok(plan.context.warnings.some(v=>v.includes('880')&&v.includes('500')))
  const viaRelay=prepare({...input,settings:native},fake,preferences,tokenizers.nerd)
  assert.equal((viaRelay.body.parameters as Record<string,unknown>).max_length,880)
  assert.equal(viaRelay.context.budget,8192-880)
  const switched=switchModel(native,GLM)
  const chat=prepare({...input,settings:switched},defaultEndpoint,preferences,tokenizers.glm)
  assert.equal(chat.body.max_tokens,880)
  assert.equal(chat.context.budget,16000-880)
  assert.match(chat.context.text,/请只扮演林晚/)
  assert.match(chat.context.text,/林晚抬起头/)
  assert.ok(chat.stops.includes('我：'))
  assert.deepEqual(chat.body.logit_bias,{'56':-100})
  assert.ok(chat.context.warnings.some(v=>v.includes('跳过 1 个多 Token 禁用词')))
  assert.deepEqual(switched.ban,['[12,34]','[56]'])
  assert.equal(switched.parameters.min_length,610)
  const forced=prepare({...input,settings:switched},{...defaultEndpoint,protocol:'native'},preferences,tokenizers.glm)
  assert.equal((forced.body.parameters as Record<string,unknown>).max_length,500)
})
test('only enabled groups affect native or completions generation, even when disabled IDs are invalid for the model',()=>{
  const input=example(KAYRA)
  input.settings.banEnabled=false
  input.settings.ban=['[1,2]']
  input.settings.banGroups=[{id:'a',enabled:true,phrases:['[32]']},{id:'b',enabled:false,phrases:['[200000000]']}]
  input.settings.disabledStops=['禁用停止序列']
  const native=prepare(input,fake,preferences,tokenizers.nerd)
  assert.deepEqual((native.body.parameters as {bad_words_ids:unknown}).bad_words_ids,[[32]])
  assert.ok(!native.stops.includes('禁用停止序列'))
  input.settings.model=GLM
  assert.deepEqual(prepare(input,fake,preferences,tokenizers.glm).body.logit_bias,{'32':-100})
})
test('native final token closes a still-open SSE connection and corrections replace their probabilities',{timeout:2500},async()=>{
  let cancelled=false
  const tok=tokenizers.nerd,plan=prepare(example(KAYRA),fake,preferences,tok)
  const bytes=(word:string,ptr:number,final=false)=>new TextEncoder().encode('event: newToken\ndata: '+JSON.stringify({
    ptr,token:word,final,logprobs:{chosen:[[tok.encode(word),[-1,-.5]]]},
  })+'\n\n')
  const res=new Response(new ReadableStream({
    start(controller){
      controller.enqueue(bytes('甲',0))
      controller.enqueue(bytes('乙',0))
      controller.enqueue(bytes('丙',1,true))
    },
    cancel(){cancelled=true},
  }),{headers:{'Content-Type':'text/event-stream'}})
  const result=await interpret(res,plan,tok,preferences,()=>{})
  assert.equal(result.text,'乙丙')
  assert.equal(cancelled,true)
  assert.deepEqual(result.probabilities.map(p=>p.text),['乙','丙'])
})
test('GLM auto budget grows into the rollover window, resets and honors fixed limits and tiers',()=>{
  const input=example(GLM)
  const tok=tokenizers.glm
  const budget=(tier:number,endpoint:Endpoint=defaultEndpoint)=>{
    const plan=prepare(input,{...endpoint,tier},preferences,tok)
    assert.ok(plan.context.tokens<=plan.context.budget)
    return plan.context.budget+input.settings.parameters.max_length
  }
  const extend=(n:number)=>{
    input.text='海上列车到站时，月亮还没升起。'.repeat(n)
    input.action.from=input.action.to=input.text.length
  }
  extend(3000)
  assert.equal(budget(1),8192)
  assert.equal(budget(2),12288)
  assert.equal(budget(3,fake),28672)
  const first=budget(3)
  assert.ok(first>28672&&first<36864)
  extend(3500)
  const later=budget(3)
  assert.ok(later>first&&later<=36864)
  extend(3800)
  assert.ok(budget(3)<later)
  input.settings.contextSize=12345
  assert.equal(budget(3),12345)
  assert.equal(budget(1),8192)
})
test('optional preamble, default bias and story-derived repetition penalty range are reflected in native requests',()=>{
  const input=example(KAYRA)
  Object.assign(input.settings,{preamble:true,defaultBias:true,dynamicPenaltyRange:true,memory:'风在吹。'})
  const {context,body}=prepare(input,fake,preferences,tokenizers.nerd)
  const params=body.parameters as Record<string,unknown>
  assert.match(String(body.input),/^⁂\n/)
  assert.equal(params.repetition_penalty_range,context.items.find(i=>i.id==='story')!.tokens)
  assert.ok((params.logit_bias_exp as {bias:number}[]).every(x=>x.bias===-.12))
  assert.ok(context.biases?.some(b=>b.name==='默认分隔符偏好'))
})
function eventStream(parts:string[],size=3) {
  const bytes=new TextEncoder().encode(parts.join(''))
  return new Response(new ReadableStream({start(c){
    for(let i=0;i<bytes.length;i+=size)c.enqueue(bytes.slice(i,i+size))
    c.close()
  }}),{headers:{'content-type':'text/event-stream'}})
}
test('Chinese fixture IDs match the official nai-js-tokenizer reference',()=>{
  const expected={
    nerd:[23430,50170,55243,50568,52672,59796,51092,49358,51387,54463,50530,52571,49726,49237],
    llama:[56235,17905,32218,41053,28037,71890,13646,3922,9953,108002,98806,72027,105062,72718,1811],
    glm:[106877,105196,98344,98937,98335,3837,107680,103228,119327,1773],
    gpt2:[38184,115,41468,26344,245,164,121,99,26344,108,44165,247,33768,114,171,120,234,17312,230,12859,106,32573,246,162,110,94,39355,229,164,113,115,16764],
    clio:[23430,50170,55243,50568,52672,59796,51092,49358,51387,54463,50530,52571,49726,49237],
    genji:[49470,46939,3062,99,48301,44165,247,33768,114,36262,35992,37163,32573,246,39157,2161,45664,16764],
    pile:[21998,117,16740,44157,27258,101,22044,22701,236,22975,6238,26552,5494,108,9078,235,46049,12363,218,39859,4340],
  }
  for(const name of Object.keys(tokenizers) as Vocabulary[]){
    const tok=tokenizers[name]
    const ids=tok.encode(example(GLM).text)
    assert.deepEqual(ids,expected[name])
    assert.deepEqual(unpackTokens(packTokens(ids,name),name),ids)
    for(const text of ['日本語と中文 mixed 123','🌍🎲猫𠮷','constructor __proto__','\n\n***\n[ Author: Sakura ]'])assert.equal(tok.decode(tok.encode(text)),text)
  }
})
test('legacy stories have their own native encodings and context limits',()=>{
  for(const [model,vocab] of [['euterpe-v2','gpt2'],['6B-v4','gpt2'],['genji-jp-6b-v2','genji'],['krake-v2','pile'],['clio-v1','clio']] as const){
    const s=example(model),tok=tokenizers[vocab]
    assert.equal(vocabulary(model),vocab)
    const plan=prepare(s,defaultEndpoint,preferences,tok)
    assert.equal(plan.route,'/ai/generate-stream')
    assert.equal(plan.context.budget+s.settings.parameters.max_length,vocab==='clio'?8192:2048)
    const raw=plan.body.input as string
    assert.equal(tok.decode(unpackTokens(raw,vocab)),s.text)
    assert.equal(Buffer.from(raw,'base64').length,tok.encode(s.text).length*2)
  }
})
test('root normalization retains mounted prefixes, rejects credentials and rogue schemes',()=>{
  assert.equal(baseUrl(' https://relay.test/api/oa/v1/ '),'https://relay.test/api')
  assert.equal(baseUrl('http://localhost:3000/ai/generate-stream'),'http://localhost:3000')
  assert.equal(baseUrl('https://relay.test/v1'),'https://relay.test')
  for(const url of ['javascript:a','file:///data','https://user:p@a.cn','https://test.cn?a=1','a.b'])assert.throws(()=>baseUrl(url))
  assert.equal(cleanKey(' Bearer secret '),'secret')
  assert.throws(()=>cleanKey('x\ny'))
})
test('routes follow model family. Native and completion overrides work',()=>{
  for(const model of [GLM,XIALONG,ERATO,KAYRA]){
    const input=example(model)
    const tok=tokenizers[vocabulary(model)]
    const plan=prepare(input,fake,preferences,tok)
    if([GLM,XIALONG].includes(model)){
      assert.equal(plan.route,'/oa/v1/completions')
      assert.ok(tok.decode(plan.body.prompt as number[]).startsWith('[gMASK]<sop><|system|>'))
      assert.ok(plan.context.text.endsWith(input.text))
      assert.equal(plan.body.top_k,model===GLM?40:250)
      assert.equal(plan.body.max_tokens,60)
    }else{
      assert.equal(plan.route,'/ai/generate-stream')
      assert.ok((plan.body.input as string).endsWith(input.text))
      const params=plan.body.parameters as Record<string,unknown>
      assert.equal(params.use_string,true)
      if(model===KAYRA){
        assert.deepEqual(params.order,[2,3,0,4,1])
        assert.equal(params.repetition_penalty,1.135)
      }
    }
    const forced=prepare(input,{...fake,protocol:'native'},{...preferences,stream:false},tok)
    assert.equal(forced.route,'/ai/generate')
    assert.equal(prepare(input,{...fake,protocol:'completions'},preferences,tok).route,'/oa/v1/completions')
    assert.ok(!JSON.stringify(plan.body).includes(fake.key))
  }
})
test('native tokenized parameters include sequences, group flags and biases',()=>{
  const input=example(KAYRA),tok=tokenizers.nerd
  input.settings.stop=['\\n','end']
  input.settings.ban=['{秘密}','[4, 8]']
  input.settings.bias=[{...newBias(),phrases:['{橘子}'],bias:-.4}]
  const plan=prepare(input,{...fake,nativeEncoding:'tokens'},preferences,tok)
  const params=plan.body.parameters as Record<string,unknown>
  assert.equal(params.use_string,false)
  assert.equal(tok.decode(unpackTokens(plan.body.input as string,'nerd')),input.text)
  assert.deepEqual((params.bad_words_ids as number[][])[1],[4,8])
  assert.deepEqual(params.stop_sequences,[tok.encode('\n'),tok.encode('end')])
  assert.deepEqual(params.logit_bias_exp,[{sequence:tok.encode('橘子'),bias:-.4,ensure_sequence_finish:false,generate_once:true}])
})
test('native SSE handles fragmented CRLF, multibyte characters, stop sequences and repeated ptr',async()=>{
  const input=example(KAYRA)
  input.settings.stop=['完结']
  const plan=prepare(input,fake,preferences,tokenizers.nerd)
  const res=eventStream([': heartbeat\r\n\r\n','event: newToken\r\ndata: {"token":"月","ptr":0}\r\n\r\n',
    'data: {"token":"星","ptr":0}\n\n','data: {"ptr":1,"token":"🌙完"}\n\n','data: {"ptr":2,"token":"结后"}'],1)
  const parts:string[]=[]
  const result=await interpret(res,plan,tokenizers.nerd,preferences,t=>parts.push(t))
  assert.equal(result.text,'星🌙')
  assert.equal(parts[0],'月')
})
test('native Base64 tokens and partial emoji reassemble. Both logprob schemas decode',async()=>{
  const input=example(ERATO),tok=tokenizers.llama
  const plan=prepare(input,{...fake,nativeEncoding:'tokens'},preferences,tok)
  const ids=tok.encode('海🌙')
  const events=ids.map((id,ptr)=>'event: newToken\ndata: '+JSON.stringify({token:packTokens([id],'llama'),ptr,final:ptr===ids.length-1})+'\n\n')
  assert.equal((await interpret(eventStream(events),plan,tok,preferences,()=>{})).text,'海🌙')
  const single=await interpret(Response.json({output:packTokens([32],'llama'),logprobs:[{chosen:[[[32],[-.5,-.2]]],after:[[[33],[-1,-1.5]]]}]}),plan,tok,preferences,()=>{})
  assert.equal(single.probabilities[0].alternatives[0].text,'B')
  const result=await interpret(Response.json({choices:[{text:'A',logprobs:{tokens:['A'],token_logprobs:[-.1],top_logprobs:[{B:-1.3}]}}]}),
    prepare(example(GLM),fake,preferences,tokenizers.glm),tokenizers.glm,preferences,()=>{})
  assert.equal(result.probabilities[0].alternatives[0].text,'B')
})
test('completion token IDs, DONE marker, explicit error and premature EOF',async()=>{
  const tok=tokenizers.glm,plan=prepare(example(GLM),fake,preferences,tok)
  const token='data: '+JSON.stringify({choices:[{text:'',token_ids:tok.encode('车门打开。')} ]})+'\n\n'
  const result=await interpret(eventStream([token,'data: [DONE]\n\n']),plan,tok,preferences,()=>{})
  assert.equal(result.text,'车门打开。')
  await assert.rejects(interpret(eventStream([token]),plan,tok,preferences,()=>{}),/断开/)
  await assert.rejects(interpret(eventStream([token,'event: error\ndata: {}\n\n']),plan,tok,preferences,()=>{}),/错误/)
})
test('loopback service sees only configured credential, no retries or redirects, cancellation closes fetch',async()=>{
  const calls:string[]=[]
  const server=createServer((req,res)=>{
    calls.push(req.url!)
    assert.equal(req.headers.authorization,'Bearer local-test-token')
    if(req.url==='/limit')return res.writeHead(429,{'Retry-After':'13'}).end('secret')
    if(req.url==='/redirect')return res.writeHead(302,{Location:'/unexpected'}).end()
    if(req.url==='/ai/generate-stream'){
      res.writeHead(201,{'content-type':'text/event-stream'})
      res.write('event: newToken\ndata: {"token":"开头"}\n\n')
      return
    }
    res.setHeader('Content-Type','application/json')
    res.end('{"output":"落笔"}')
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const endpoint={...fake,url:'http://127.0.0.1:'+(server.address() as AddressInfo).port}
  try{
    const c=new AbortController(),tok=tokenizers.nerd
    await assert.rejects(request(endpoint,'/limit',c.signal),/429.*13/)
    await assert.rejects(request(endpoint,'/redirect',c.signal),/无法连接/)
    const single=prepare(example(KAYRA),endpoint,{...preferences,stream:false},tok)
    const result=await generate(endpoint,single,tok,preferences,c.signal,()=>{})
    assert.equal(result.text,'落笔')
    await assert.rejects(generate(endpoint,prepare(example(KAYRA),endpoint,preferences,tok),tok,preferences,c.signal,()=>c.abort()),{name:'AbortError'})
    assert.deepEqual(calls,['/limit','/redirect','/ai/generate','/ai/generate-stream'])
  }finally{server.closeAllConnections();server.close()}
})
