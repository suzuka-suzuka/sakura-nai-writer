export type InputMode = 'do'|'say'|'story'|'instruct'
const directions:Record<string,[string,string]> = {
  n:['north','北'],s:['south','南'],w:['west','西'],e:['east','东'],ne:['northeast','东北'],sw:['southwest','西南'],
  nw:['northwest','西北'],se:['southeast','东南'],u:['up','上'],d:['down','下'],
}
export function adventureInput(input:string,mode:InputMode,previous=''){
  let text=input.trim()
  if(!text)return ''
  if(mode==='story') return text
  if(mode==='instruct')return '{ '+text+' }'
  if(text.startsWith('!')&&text.length>1)return '> '+text.slice(1).trim()
  if(/^[“"]/.test(text)){mode='say';text=text.replace(/^[“"]|[”"]$/g,'').trim()}
  if(text.startsWith('>')){mode='do';text=text.slice(1).trim()}
  const cn=/[\p{Script=Han}]/u.test(text) || (!/[a-z]{2}/i.test(text)&&/\p{Script=Han}/u.test(previous.slice(-256)))
  const ellipsis=/[*，,]$/.test(text)
  const cmd=text.toLowerCase()
  text=text.replace(/\*$/,'')
  if(mode==='do'){
    if(cmd==='l')text=cn?'环顾四周':'look around'
    if(cmd==='i')text=cn?'检查随身物品':'check your inventory'
    if(cmd==='z')text=cn?'原地等待':'wait'
    if(/^x\s+/i.test(cmd))text=(cn?'仔细查看':'examine the ')+text.slice(2).trim()
    if(Object.hasOwn(directions,cmd)) text=cn?'向'+directions[cmd][1]+'走':'go '+directions[cmd][0]
    if(text==='!')return cn?'> 你':'> You'
    if(text==='?')return cn?'> 你询问':'> You ask'
    if(!ellipsis&&!/[.?!。？！…]$/.test(text))text+=cn?'。':'.'
    return '> '+(cn?'你':'You ')+text
  }
  const verb=/[?？]$/.test(text)?cn?'问':'ask':/[!！]$/.test(text)?cn?'喊':'yell':cn?'说':'say'
  const lead=cn?'> 你'+verb+'：“':'> You '+verb+' "'
  if(/^[?!]$/.test(text))return lead
  if(!cn)text=text.charAt(0).toUpperCase()+text.slice(1)
  if(!ellipsis&&!/[.?!。？！…]$/.test(text))text+=cn?'。':'.'
  return lead+text+(ellipsis?'':cn?'”':'"')
}
