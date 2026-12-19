import { Button, Modal, useStudio } from './common'
import { Settings } from './Settings'
import { Confirm, Details, Help, NewStory, Placeholders, Shelves } from './StoryDialogs'
import { HistoryDialog, Outline, Statistics } from './HistoryDialogs'
import { ContextDialog, EphemeralDialog, ExpandedField, Placements, TokenizerDialog } from './ContextDialogs'
import { BiasDialog, PresetDialog } from './ParameterDialogs'
import { LoreDialog } from './LoreDialog'
import { Inspiration, TitleDialog, ToolDialog } from './WritingDialogs'
import { ProbabilityDialog } from './ProbabilityDialog'
import { ExportDialog, ScenarioDialog } from './ExportDialogs'
import { ScreenshotDialog } from './ScreenshotDialog'
import { ScriptDialog } from './ScriptDialog'
export function Layers(){
  const w=useStudio()
  const reading=w.state.reading
  const stack=w.state.layers.map((layer,i)=>{
    if(layer.kind==='settings')return <Settings key={i} initial={layer.key} text={layer.text}/>
    if(layer.kind==='scripts')return <ScriptDialog key={i}/>
    if(layer.kind==='confirm')return <Confirm key={i} prompt={layer.prompt!}/>
    if(layer.kind==='new')return <NewStory key={i} shelf={layer.key}/>
    if(layer.kind==='details')return <Details key={i}/>
    if(layer.kind==='shelves')return <Shelves key={i}/>
    if(layer.kind==='placeholders')return <Placeholders key={i} imported={layer.imported!}/>
    if(layer.kind==='help')return <Help key={i}/>
    if(layer.kind==='history')return <HistoryDialog key={i}/>
    if(layer.kind==='stats')return <Statistics key={i}/>
    if(layer.kind==='outline')return <Outline key={i}/>
    if(layer.kind==='context')return <ContextDialog key={i} previous={layer.key==='previous'}/>
    if(layer.kind==='placements')return <Placements key={i}/>
    if(layer.kind==='expand')return <ExpandedField key={i} field={layer.key as 'memory'|'note'|'system'|'prefill'}/>
    if(layer.kind==='ephemeral')return <EphemeralDialog key={i}/>
    if(layer.kind==='tokenizer')return <TokenizerDialog key={i}/>
    if(layer.kind==='presets')return <PresetDialog key={i}/>
    if(layer.kind==='bias')return <BiasDialog key={i}/>
    if(layer.kind==='lore')return <LoreDialog key={i} initial={layer.key} text={layer.text}/>
    if(layer.kind==='tool')return <ToolDialog key={i} initial={layer.key} range={layer.range??w.state.selection} instruction={layer.text}/>
    if(layer.kind==='inspiration')return <Inspiration key={i} initial={layer.key}/>
    if(layer.kind==='title')return <TitleDialog key={i}/>
    if(layer.kind==='probabilities')return <ProbabilityDialog key={i} initial={layer.key}/>
    if(layer.kind==='export')return <ExportDialog key={i}/>
    if(layer.kind==='scenario')return <ScenarioDialog key={i}/>
    if(layer.kind==='screenshot')return <ScreenshotDialog key={i} selection={layer.text}/>
    return null
  })
  return <>{stack}
    {reading&&<Modal width="small" title="正在导入" onClose={()=>reading.controller.abort()}
      footer={<Button onClick={()=>reading.controller.abort()}>取消导入</Button>}>
      <p className="wrap">{reading.name}</p>
    </Modal>}
  </>
}
