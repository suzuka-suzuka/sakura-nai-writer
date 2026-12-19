import { Bird, Cat, CloudMoon, Coffee, Flower2, Moon, RefreshCw, Sparkle, Square, X, type LucideIcon } from 'lucide-react'
import { Field, IconButton, Select, Slider, Toggle, useStudio } from './common'
import type { Preferences } from '../core/types'

const avatars:Record<string,[string,LucideIcon]>={
  flower:['花朵',Flower2],cat:['小猫',Cat],bird:['飞鸟',Bird],moon:['月亮',Moon],
  coffee:['咖啡',Coffee],star:['星光',Sparkle],cloud:['夜云',CloudMoon],
}
export function ReaderSettings(){
  const w=useStudio(),p=w.prefs
  return <div className="stack">
    <h4>读者点评</h4>
    <Field label="显示方式" help="使用当前故事模型生成点评。每条点评会单独向当前 API 发起一次写作请求，可能消耗额度。">
      <Select label="点评显示方式" value={p.readerMode} options={[['off','关闭 · 仍可用写作助手'],['always','常驻 · 点击头像请求点评'],['automatic','自动 · 有点评时显示']]}
        onChange={id=>w.preferences({readerMode:id as Preferences['readerMode'],readerChance:id==='automatic'&&!p.readerChance?20:p.readerChance})}/>
    </Field>
    {p.readerMode!=='off'&&<>
      <Slider label="自动点评概率 (%)" min={0} max={100} value={p.readerChance} onChange={readerChance=>w.preferences({readerChance})}/>
      <small>{p.readerChance?'每次成功续写后，有 '+p.readerChance+'% 的概率额外请求一条点评。':'当前只在点击头像时请求点评。'}</small>
      <Field label="头像"><div className="row wrap">
        {Object.entries(avatars).map(([id,[label,Icon]])=><IconButton key={id} icon={Icon} active={id===p.readerAvatar} label={label} onClick={()=>w.preferences({readerAvatar:id})}/>)}
      </div></Field>
      <Field label="点评偏好"><textarea rows={2} aria-label="点评偏好" value={p.readerPrompt} placeholder="例如，留意人物动机和伏笔。" onChange={e=>w.preferences({readerPrompt:e.target.value})}/></Field>
      <Toggle label="下次续写时清空点评" value={p.clearReader} onChange={clearReader=>w.preferences({clearReader})}/>
    </>}
  </div>
}

export function Reader(){
  const w=useStudio(),reader=w.state.reader
  if(w.prefs.readerMode==='off'||(!reader&&w.prefs.readerMode!=='always'))return null
  const Icon=avatars[w.prefs.readerAvatar]?.[1]??Flower2
  return <div className={'reader-card row'+(reader?'':' waiting')}>
    <IconButton icon={Icon} label="请求读者点评" className="reader-avatar" size={19} disabled={w.busy||!!reader?.controller} onClick={()=>void w.readerComment()}/>
    {reader?<><div className="reader-response grow scroll" aria-live="polite">{reader.text||'正在读你的故事…'}</div>
      {reader.controller?<IconButton icon={Square} label="停止点评" size={14} onClick={()=>w.dismissReader()}/>:<>
        <IconButton icon={RefreshCw} size={14} label="换一条点评" disabled={w.busy} onClick={()=>void w.readerComment()}/>
        <IconButton icon={X} size={15} label="清空点评" onClick={()=>w.dismissReader()}/>
      </>}</>:<button className="text-action" onClick={()=>void w.readerComment()} disabled={w.busy}>听听读者的想法</button>}
  </div>
}
