import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Copy, Download, FileArchive, Square } from 'lucide-react'
import { coverUrl } from '../core/examples'
import { palettes } from '../core/models'
import { download, errorText } from '../core/utils'
import { canvasBlob, layoutPrint, renderPage } from '../files/print'
import { Button, Field, IconButton, Modal, Select, Slider, Toggle, useStudio } from './common'

export function ScreenshotDialog({selection}:{selection?:string}){
  const w=useStudio()
  const [options,setOptions]=useState({width:1080,maxHeight:4096,size:36,padding:78,spacing:1.8,theme:w.prefs.theme,font:w.prefs.font,
    title:w.story.title,author:'',footer:true,indent:w.prefs.indent,showCover:!!w.story.cover&&w.prefs.showCover,format:'image/png'})
  const patch=(part:Partial<typeof options>)=>setOptions(prev=>({...prev,...part}))
  const [image,setImage]=useState<HTMLImageElement>()
  const [current,setCurrent]=useState(0)
  const [progress,setProgress]=useState(0)
  const [error,setError]=useState('')
  const cancel=useRef(false)
  const canvas=useRef<HTMLCanvasElement>(null)
  const text=selection??w.text
  const cover=coverUrl(w.story.cover)
  const basename=w.story.title.trim()||'故事'
  const suffix=options.format==='image/png'?'.png':'.jpg'
  useEffect(()=>{
    if(!cover||!options.showCover)return
    let active=true
    const art=new Image()
    art.onload=()=>{if(active)setImage(art)}
    art.onerror=()=>{if(active){setOptions(prev=>({...prev,showCover:false}));w.notify('封面加载失败，已改用纯色页眉',true)}}
    art.src=cover
    return ()=>{active=false}
  },[cover,options.showCover,w])
  const palette=options.theme==='custom'?w.prefs.palette:palettes[options.theme]
  const fonts={sans:'"Segoe UI","Microsoft YaHei",sans-serif',serif:'Georgia,"Noto Serif SC","Songti SC","SimSun",serif',mono:'Consolas,monospace',custom:w.prefs.customFont||'serif'}
  const font=fonts[options.font]
  const result=useMemo(()=>{
    try{return {layout:layoutPrint(text,{...options,font,palette,cover:options.showCover?image:undefined})}}
    catch(e){return {error:errorText(e)}}
  },[text,options,font,palette,image])
  const layout=result.layout,total=layout?.pages.length??0
  const index=Math.max(0,Math.min(current,total-1))
  const loading=!!cover&&options.showCover&&!image,working=progress>0,disabled=working||loading||!!error||!layout
  useEffect(()=>{
    const el=canvas.current
    if(!layout||!el)return
    try{renderPage(el,layout,index);setError('')}
    catch(e){setError(errorText(e))}
  },[index,layout])
  const fileName=(i:number)=>basename+(total>1?'-'+String(i+1).padStart(3,'0'):'')+suffix
  async function save(){
    if(canvas.current)download(await canvasBlob(canvas.current,options.format),fileName(index))
  }
  async function copy(){
    if(!canvas.current)return
    const blob=canvasBlob(canvas.current,'image/png')
    await navigator.clipboard.write([new ClipboardItem({'image/png':blob})])
    w.notify('已复制当前页图片')
  }
  async function saveAll(){
    if(!layout||working)return
    cancel.current=false
    setProgress(1)
    const page=document.createElement('canvas')
    const entries:Record<string,Uint8Array>={}
    let size=0
    try{
      const {zipSync}=await import('fflate')
      for(let i=0;i<total;i++){
        if(cancel.current)return
        setProgress(i+1)
        renderPage(page,layout,i)
        const blob=await canvasBlob(page,options.format)
        size+=blob.size
        if(size>180*1024*1024)throw new Error('打包超过 180 MB，请选用 JPEG 或分段导出')
        entries[String(i+1).padStart(4,'0')+suffix]=new Uint8Array(await blob.arrayBuffer())
      }
      if(!cancel.current)download(new Blob([new Uint8Array(zipSync(entries,{level:0}))],{type:'application/zip'}),basename+' · 长图.zip')
    }finally{
      page.width=page.height=0
      setProgress(0)
    }
  }
  return <Modal title={selection?'选段长图':'导出长图'} width="full" className="image-dialog" subtitle="在浏览器内排版，超出单页高度的内容会自动分页。"
    onClose={()=>{cancel.current=true;w.close()}} footer={<>
      {working?<><small>正在打包 {progress} / {total}</small><Button icon={Square} onClick={()=>{cancel.current=true}}>取消打包</Button></>:<>
        {typeof ClipboardItem!=='undefined'&&navigator.clipboard&&<IconButton icon={Copy} label="复制当前页图片" disabled={disabled} onClick={()=>void copy().catch(w.fail)}/>}
        <span className="grow"/>
        {total>1&&<Button icon={FileArchive} disabled={disabled} onClick={()=>void saveAll().catch(w.fail)}>打包全部</Button>}
        <Button variant="primary" icon={Download} disabled={disabled} onClick={()=>void save().catch(w.fail)}>{total>1?'下载当前页':'下载图片'}</Button>
      </>}
    </>}>
    <div className="split-layout image-layout">
      <fieldset disabled={working} className="scroll stack image-controls">
        <div className="field-grid">
          <Field label="配色"><Select label="图片配色" value={options.theme} options={[['midnight','夜樱'],['ink','墨色'],['paper','纸张'],['custom','自定义主题']]} onChange={v=>patch({theme:v as typeof options.theme})}/></Field>
          <Field label="格式"><Select label="图片格式" value={options.format} options={[['image/png','PNG'],['image/jpeg','JPEG']]} onChange={format=>patch({format})}/></Field>
        </div>
        <Field label="标题"><input aria-label="图片标题" value={options.title} onChange={e=>patch({title:e.target.value})} placeholder="留空以隐藏"/></Field>
        <Field label="署名"><input aria-label="图片署名" value={options.author} onChange={e=>patch({author:e.target.value})} placeholder="可选"/></Field>
        {cover&&<Toggle label="显示故事封面" value={options.showCover} onChange={showCover=>patch({showCover})}/>}
        <Toggle label="显示页脚和页码" value={options.footer} onChange={footer=>patch({footer})}/>
        <Toggle label="段首缩进" value={options.indent} onChange={indent=>patch({indent})}/>
        <Field label="字体"><Select label="图片字体" value={options.font} options={[['serif','宋体 / 衬线'],['sans','黑体 / 无衬线'],['mono','等宽字体'],['custom','自选字体',!w.prefs.customFont]]} onChange={v=>patch({font:v as typeof options.font})}/></Field>
        <Slider label="字号" min={16} max={70} value={options.size} onChange={size=>patch({size})}/>
        <Slider label="行距" min={1.2} max={2.6} step={.05} value={options.spacing} onChange={spacing=>patch({spacing})}/>
        <Slider label="图片宽度" min={640} max={2048} step={8} value={options.width} onChange={width=>patch({width})}/>
        <Slider label="页边距" min={20} max={180} value={options.padding} onChange={padding=>patch({padding})}/>
        <Slider label="单页高度上限" min={1024} max={8192} step={64} value={options.maxHeight} onChange={maxHeight=>patch({maxHeight})}/>
      </fieldset>
      <div className="grow image-gallery">
        <div className="scroll grow" key={index}>
          {result.error||error?<div className="empty warning-text">{result.error||error}</div>:null}
          {loading&&<div className="empty">正在加载封面…</div>}
          {layout&&<canvas ref={canvas} hidden={!!error||loading} aria-label="图片预览"/>}
        </div>
        {!!layout&&<div className="row">
          <IconButton icon={ChevronLeft} label="上一页图片" disabled={index<=0} onClick={()=>setCurrent(index-1)}/>
          <small>{index+1} / {total} 页 · {options.width} × {layout.pages[index].height} 像素</small>
          <IconButton icon={ChevronRight} label="下一页图片" disabled={index+1>=total} onClick={()=>setCurrent(index+1)}/>
        </div>}
      </div>
    </div>
  </Modal>
}
