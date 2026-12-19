import RELEASE from '@jitl/quickjs-wasmfile-release-sync'
import location from '@jitl/quickjs-wasmfile-release-sync/wasm?url'
import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core'
import guest from './guest.txt?raw'
import { makeVM } from './vm'
import { errorText } from '../core/utils'
import type { ScriptEvent } from './model'

let instance:ReturnType<typeof makeVM>|undefined
self.onmessage=async (event:MessageEvent<ScriptEvent>)=>{
  try{
    if(!instance){
      const variant=newVariant(RELEASE,{wasmLocation:new URL(location,self.location.href).href})
      instance=makeVM(await newQuickJSWASMModuleFromVariant(variant),guest)
    }
    self.postMessage({result:instance.run(event.data)})
  }catch(e){self.postMessage({error:errorText(e)})}
}
