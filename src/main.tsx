import { createRoot } from 'react-dom/client'
import { Studio } from './studio'
import { StudioContext } from './ui/common'
import { App } from './ui/App'
import './ui/base.css'
import './ui/desk.css'
import './ui/model-picker.css'
import './ui/dialogs.css'

const studio=new Studio()
createRoot(document.getElementById('root')!).render(<StudioContext.Provider value={studio}><App/></StudioContext.Provider>)
void studio.init()
if(import.meta.env.PROD&&'serviceWorker' in navigator){
  window.addEventListener('load',()=>{
    void navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'})
      .catch(()=>studio.notify('暂未启用离线缓存，仍可以在线写作'))
  },{once:true})
}
