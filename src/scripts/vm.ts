import type { QuickJSWASMModule } from 'quickjs-emscripten-core'
import { transform } from 'sucrase'
import type { ScriptEvent, ScriptResult } from './model'
import { asString, isRecord } from '../core/utils'

// No window, fetch, storage or host callbacks are exposed to the interpreter.
// The outer worker also has a watchdog, covering the TS parser and WASM startup.
export function makeVM(module:QuickJSWASMModule,guest:string,timeout=850) {
  const vm=module.newContext()
  vm.runtime.setMemoryLimit(32*1024*1024)
  vm.runtime.setMaxStackSize(512*1024)
  let deadline=performance.now()+timeout
  vm.runtime.setInterruptHandler(()=>performance.now()>deadline)
  vm.unwrapResult(vm.evalCode(guest,'sakura-runtime.js',{type:'global'})).dispose()
  const dispatch=vm.getProp(vm.global,'__run')
  function run(input:ScriptEvent):ScriptResult {
    if('item' in input){
      const code=transform(input.item.script.code,{transforms:['typescript'],disableESTransforms:true}).code
      input={...input,item:{...input.item,script:{...input.item.script,code}}}
    }
    const source=JSON.stringify(input)
    if(source.length>4*1024*1024)throw new Error('脚本可处理的故事数据最多为 4 M 字符')
    deadline=performance.now()+timeout
    const json=vm.newString(source)
    try{
      vm.setProp(vm.global,'__result',vm.undefined)
      vm.unwrapResult(vm.callFunction(dispatch,vm.undefined,json)).dispose()
      while(vm.runtime.hasPendingJob()){
        if(performance.now()>deadline)throw new Error('脚本执行超时')
        vm.unwrapResult(vm.runtime.executePendingJobs(100))
      }
      if(performance.now()>deadline)throw new Error('脚本执行超时')
      const result=vm.getProp(vm.global,'__result')
      let serialized:string
      try{
        if(vm.typeof(result)!=='string')throw new Error('脚本未能完成，请检查异步操作或减少使用的内存')
        serialized=vm.getString(result)
      }finally{result.dispose()}
      if(serialized.length>4*1024*1024)throw new Error('脚本输出过长')
      const value:unknown=JSON.parse(serialized)
      if(!isRecord(value)||!value.ok)throw new Error(isRecord(value)?asString(value.error,'运行失败'):'返回值无效')
      if(!isRecord(value.storage)||JSON.stringify(value.storage).length>524288)throw new Error('脚本存储上限为 512 K 字符')
      if(!Array.isArray(value.log)||!value.log.every(x=>typeof x==='string')||!Array.isArray(value.hooks))throw new Error('脚本输出格式无效')
      return value as unknown as ScriptResult
    }catch(e){
      if(performance.now()>deadline)throw new Error('脚本执行超时')
      throw e
    }finally{json.dispose()}
  }
  return {run,dispose(){dispatch.dispose();vm.dispose()}}
}
