import type { Palette } from '../core/types'
import { isRecord } from '../core/utils'

const fields:Record<keyof Palette,string>={
  inset:'bg0',panel:'bg1',canvas:'bg2',accent:'textHeadings',text:'textMain',
  prompt:'textPrompt',user:'textUser',ai:'textAI',edit:'textEdit',
}
const hex=(n:number)=>n.toString(16).padStart(2,'0')

// Import color values only. A theme's stylesheets, CSS expressions, images
// and custom webfonts must never be applied to the workspace.
function color(value:unknown){
  if(typeof value!=='string')return
  const s=value.trim().toLowerCase()
  if(/^#[0-9a-f]{3,4}$/.test(s))return '#'+Array.from(s.slice(1,4),c=>c+c).join('')
  if(/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(s))return s.slice(0,7)
  const match=/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(?:0?\.\d+|0|1(?:\.0+)?))?\s*\)$/.exec(s)
  const channels=match?.slice(1,4).map(Number)
  if(channels?.every(n=>n<=255))return '#'+channels.map(hex).join('')
}
export function lightColor(hex:string) {
  const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)
    .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
  return .2126*r+.7152*g+.0722*b>.2
}
export function parseTheme(raw:unknown):Palette{
  if(!isRecord(raw)||!isRecord(raw.colors))throw new Error('请选择包含 colors 的 .naiTheme 主题文件')
  const palette={} as Palette
  for(const key of Object.keys(fields) as (keyof Palette)[]){
    const v=color(raw.colors[fields[key]])
    if(!v)throw new Error('无法读取主题颜色 '+fields[key]+'，请使用 HEX 或 RGB 颜色')
    palette[key]=v
  }
  return palette
}
export function exportTheme(p:Palette){
  const colors=Object.fromEntries(Object.entries(fields).map(([key,name])=>[name,p[key as keyof Palette]]))
  return {
    name:'Sakura Writer',
    fonts:{default:'system-ui, sans-serif',code:'monospace',field:'system-ui, sans-serif',headings:'serif',selectedHeadings:'serif',selectedDefault:'system-ui'},
    colors:{...colors,bg3:p.canvas,textHeadingsOptions:[p.accent,p.prompt,p.user,p.edit],textMainOptions:[p.text,p.ai,p.user,p.edit],
      textDisabled:p.text+'99',textPlaceholder:p.text+'80',textHighlight:p.accent+'66',warning:lightColor(p.canvas)?'#aa3440':'#ff909a',
      lowIntensityColor:p.user,midIntensityColor:p.accent,highIntensityColor:p.edit},
    breakpoints:{mobile:'810px',desktop:'1100px'},transitions:{interactive:'0.15s ease'},global:'',
  }
}
