import type { Palette, Run } from '../core/types'
import { styles } from '../core/manuscript'

export function markdown(runs:Run[]) {
  return runs.map(r=>{
    const text=r.text
    if(!r.style)return text
    return text.split('\n').map(line=>{
      if(!line.trim())return line
      let part=line.trim()
      if(r.style&styles.bold)part='**'+part+'**'
      if(r.style&styles.italic)part='*'+part+'*'
      if(r.style&styles.underline)part='<u>'+part+'</u>'
      if(r.style&styles.strike)part='~~'+part+'~~'
      return line.slice(0,line.length-line.trimStart().length)+part+line.slice(line.trimEnd().length)
    }).join('\n')
  }).join('')
}

export type PrintOptions={
  width:number
  maxHeight:number
  padding:number
  font:string
  size:number
  spacing:number
  title:string
  author:string
  palette:Palette
  cover?:HTMLImageElement
  footer:boolean
  indent:boolean
}
type PrintLine={value:string;y:number}
export type PrintPage={lines:PrintLine[];height:number}
type PrintLayout={pages:PrintPage[];options:PrintOptions;head:number;lineHeight:number}
const badStart=/^[。\]》，、！？：；…）」』”’】〉,.!?;:%)]/u
const badEnd=/[（【《〈“‘「『[(]$/u
const english=/^[a-zA-Z0-9'-]+$/
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'grapheme'}):undefined
function glyphs(text:string){
  return segmenter?Array.from(segmenter.segment(text),g=>g.segment):Array.from(text)
}
// Measure each glyph once. Avoid repeatedly measuring increasingly long lines
// in book-length passages. A line never splits an emoji or a surrogate pair.
export function wrapParagraph(text:string,width:number,measure:(value:string)=>number) {
  if(!text)return ['']
  const chars=glyphs(text)
  const result:string[]=[]
  let start=0
  while(start<chars.length){
    let end=start,x=0
    while(end<chars.length){
      x+=measure(chars[end])
      if(x>width&&end>start)break
      end++
    }
    if(end<chars.length){
      if(english.test(chars[end])&&english.test(chars[end-1])){
        let split=end-1
        while(split>start&&english.test(chars[split-1]))split--
        if(split>start)end=split
      }
      while(end>start+1&&(badStart.test(chars[end])||badEnd.test(chars[end-1])))end--
    }
    result.push(chars.slice(start,end).join(''))
    start=end
  }
  return result
}
function context(canvas:HTMLCanvasElement){
  const ctx=canvas.getContext('2d')
  if(!ctx)throw new Error('无法创建图片，请减小宽度或单页高度')
  return ctx
}
export function layoutPrint(text:string,options:PrintOptions):PrintLayout {
  const {width,padding,size,font,spacing,title,author,cover,maxHeight,footer,indent}=options
  const ctx=context(document.createElement('canvas'))
  ctx.font=`${size}px ${font}`
  const metrics=new Map<string,number>()
  const measure=(value:string)=>{
    if(!metrics.has(value))metrics.set(value,ctx.measureText(value).width)
    return metrics.get(value)!
  }
  const lineHeight=Math.ceil(size*spacing)
  const head=cover?Math.floor(width*.31):title||author?Math.ceil(size*((title?2.3:0)+(author?1.3:0)+1.3)):0
  const bottom=padding+(footer?size*2:0)
  const pages:PrintPage[]=[]
  let page:PrintPage={lines:[],height:0},y=padding+head
  const endPage=()=>{
    page.height=Math.min(maxHeight,Math.ceil(y+bottom))
    pages.push(page)
    page={lines:[],height:0}
    y=padding
  }
  const available=width-padding*2
  if(available<size*4||maxHeight<y+lineHeight+bottom)throw new Error('页面过窄或过短，请调整字号、边距或单页高度。')
  for(const p of text.split('\n')){
    const paragraph=indent&&p.trim()&&!/^\s/.test(p)?'　　'+p:p
    const lines=wrapParagraph(paragraph,available,measure)
    for(const value of lines){
      if(y+lineHeight+bottom>maxHeight&&page.lines.length)endPage()
      page.lines.push({value,y})
      y+=lineHeight
    }
    y+=Math.round(size*.45)
  }
  if(page.lines.length||!pages.length)endPage()
  return {pages,options,head,lineHeight}
}

export function renderPage(canvas:HTMLCanvasElement,layout:PrintLayout,index:number) {
  const {options,pages,head,lineHeight}=layout
  const {width,padding,size,font,palette,title,author,cover,footer}=options
  const page=pages[index]
  canvas.width=width
  canvas.height=page.height
  const ctx=context(canvas)
  ctx.fillStyle=palette.canvas
  ctx.fillRect(0,0,width,page.height)
  ctx.textBaseline='middle'
  const area=width-padding*2
  if(index===0&&head){
    if(cover){
      const height=head+padding
      const scale=Math.max(width/cover.naturalWidth,height/cover.naturalHeight)
      const w=cover.naturalWidth*scale,h=cover.naturalHeight*scale
      ctx.save()
      ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip()
      ctx.drawImage(cover,(width-w)/2,(height-h)/2,w,h)
      const wash=ctx.createLinearGradient(0,0,0,height)
      wash.addColorStop(0,palette.canvas+'11')
      wash.addColorStop(.52,palette.canvas+'88')
      wash.addColorStop(1,palette.canvas)
      ctx.fillStyle=wash;ctx.fillRect(0,0,width,height)
      ctx.restore()
    }
    const baseline=padding+head-size*1.45
    if(title){
      ctx.font=`bold ${size*1.45}px ${font}`
      ctx.fillStyle=palette.text
      ctx.fillText(title,padding,baseline-(author?size*1.48:0),area)
    }
    if(author){
      ctx.font=`${size*.8}px ${font}`
      ctx.fillStyle=palette.text
      ctx.fillText(author,padding,baseline,area)
    }
    if(!cover){
      ctx.fillStyle=palette.accent
      ctx.fillRect(padding,padding+head-size*.42,Math.round(size*2),3)
    }
  }
  ctx.font=`${size}px ${font}`
  ctx.fillStyle=palette.text
  for(const line of page.lines)ctx.fillText(line.value,padding,line.y+lineHeight/2,area)
  if(footer){
    const y=page.height-padding-size*.35
    ctx.fillStyle=palette.accent
    ctx.globalAlpha=.32
    ctx.fillRect(padding,y-size,area,2)
    ctx.globalAlpha=.85
    ctx.fillStyle=palette.text
    ctx.font=`${size*.65}px ${font}`
    ctx.fillText(index&&title?title:'Sakura Writer',padding,y,area*.75)
    ctx.textAlign='right'
    ctx.fillText((index+1)+'  /  '+pages.length,width-padding,y)
    ctx.globalAlpha=1
  }
}
export function canvasBlob(canvas:HTMLCanvasElement,format:string) {
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('图片编码失败，请降低单页高度')),format,.94))
}
