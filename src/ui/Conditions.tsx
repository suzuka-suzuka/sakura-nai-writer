import { Plus, X } from 'lucide-react'
import type { Condition, LoreEntry, MatchSource, MathTerm, NumericValue } from '../core/types'
import { sources } from '../core/conditions'
import { Button, Field, IconButton, NumberBox, Select, Toggle, useStudio } from './common'
import { ModelPicker } from './ModelPicker'

const types:[Condition['type'],string][]=[
  ['key','关键词匹配'],['lore','其他条目已触发'],['random','随机概率 %'],['model','当前模型'],['storymode','写作模式'],
  ['equation','数值比较'],['string','字符串比较'],['and','满足全部 · AND'],['or','满足任意 · OR'],['not','否定 · NOT'],['true','始终成立'],
]
const sourceNames:Record<MatchSource,string>={story:'正文',memory:'记忆',an:'作者注',lore:'设定集'}
const keyRule=():Condition=>({type:'key',key:'',range:1000,in:['story']})
function newRule(type:string,model:string,id:string):Condition {
  switch(type){
    case 'lore':return {type,entryId:id}
    case 'model':return {type,model}
    case 'storymode':return {type,mode:'normal'}
    case 'random':return {type,chance:50}
    case 'string':return {type,left:'storyText',comparison:'includes',right:''}
    case 'equation':return {type,terms:[{value:'currentStep'}],comparison:'>=',target:1}
    case 'true':return {type}
    case 'not':return {type,condition:keyRule()}
    case 'and':case 'or':return {type,children:[keyRule()]}
    default:return keyRule()
  }
}
function NumericField({value,onChange}:{value:NumericValue;onChange:(v:NumericValue)=>void}){
  return <div className="row grow">
    <Select label="数值来源" value={typeof value==='number'?'literal':value}
      options={[['literal','数字'],['currentStep','生成步数'],['paragraphCount','段落数'],['characterCount','字符数']]}
      onChange={v=>onChange(v==='literal'?0:v as NumericValue)}/>
    {typeof value==='number'&&<NumberBox label="数值" value={value} min={-1e10} max={1e10} step={.01} onChange={onChange}/>}
  </div>
}
function StringField({value,onChange}:{value:string;onChange:(v:string)=>void}){
  const options:[string,string][]=[['storyText','正文'],['memoryText','记忆'],['authorsNoteText','作者注']]
  const literal=!options.some(([name])=>name===value)
  return <div className="row">
    <Select label="文本来源" value={literal?'':value} options={[...options,['','自填文本']]} onChange={onChange}/>
    {literal&&<input aria-label="比较文本" value={value} onChange={e=>onChange(e.target.value)}/>}
  </div>
}
type Props={entry:LoreEntry;depth:number;rule:Condition;onChange:(c:Condition)=>void;onDelete:()=>void}
function RuleRow({entry,depth,rule:c,onChange:set,onDelete}:Props){
  const w=useStudio()
  const other=w.settings.lorebook.entries.filter(a=>a.id!==entry.id)
  function editTerm(i:number,part:Partial<MathTerm>){
    if(c.type==='equation')set({...c,terms:c.terms.map((t,j)=>i===j?{...t,...part}:t)})
  }
  return <div className={'rule-row stack-sm '+(depth?'nested':'group-card')}>
    <div className="row">
      <Select label="条件类型" value={c.type} options={types.filter(([id])=>depth<12||id===c.type||!['not','or','and'].includes(id))}
        onChange={v=>set(newRule(v,w.settings.model,other[0]?.id??''))}/>
      <IconButton label="删除条件" icon={X} onClick={onDelete}/>
    </div>
    {c.type==='and'||c.type==='or'?<>
      {c.children.map((rule,i)=><RuleRow entry={entry} key={i} depth={depth+1} rule={rule}
        onChange={next=>set({...c,children:c.children.map((a,j)=>i===j?next:a)})}
        onDelete={()=>set({...c,children:c.children.filter((_,j)=>i!==j)})}/>)}
      <Button icon={Plus} onClick={()=>set({...c,children:[...c.children,keyRule()]})}>添加子条件</Button>
    </>:c.type==='not'?<RuleRow entry={entry} depth={depth+1} rule={c.condition} onChange={condition=>set({...c,condition})} onDelete={onDelete}/>:
    c.type==='key'?<>
      <input aria-label="条件关键词" placeholder="关键词、组合或正则" value={c.key} onChange={ev=>set({...c,key:ev.target.value})}/>
      <div className="chips">{sources.map(source=><button aria-pressed={c.in.includes(source)} disabled={c.in.length===1&&c.in.includes(source)} key={source}
        onClick={()=>set({...c,in:c.in.includes(source)?c.in.filter(k=>k!==source):[...c.in,source]})}>{sourceNames[source]}</button>)}</div>
      {c.in.includes('story')&&<Field label="正文回看字符数 · 0 表示全文"><NumberBox label="正文回看字符数" max={1e7} value={c.range} onChange={range=>set({...c,range})}/></Field>}
    </>:c.type==='lore'?<Select label="关联条目" value={c.entryId} options={[['','选择其他条目'],...other.map(t=>[t.id,t.displayName||'未命名条目'] as [string,string])]} onChange={entryId=>set({...c,entryId})}/>:
    c.type==='storymode'?<Select label="触发模式" value={c.mode} options={[['normal','故事'],['adventure','文字冒险']]} onChange={mode=>set({...c,mode:mode==='adventure'?'adventure':'normal'})}/>:
    c.type==='model'?<ModelPicker label="触发模型" value={c.model} onChange={model=>set({...c,model})}/>:
    c.type==='random'?<NumberBox label="触发概率" min={0} max={100} step={.1} value={c.chance} onChange={chance=>set({...c,chance})}/>:
    c.type==='string'?<>
      <StringField value={c.left} onChange={left=>set({...c,left})}/>
      <Select label="字符串比较方式" value={c.comparison} options={[['equals','等于'],['includes','包含'],['startswith','开头是'],['endswith','结尾是']]}
        onChange={comparison=>set({...c,comparison:comparison as typeof c.comparison})}/>
      <StringField value={c.right} onChange={right=>set({...c,right})}/>
    </>:c.type==='equation'?<>
      <small>按顺序从左到右计算</small>
      {c.terms.map((term,i)=><div key={i} className="row">
        {!!i&&<Select className="operator" label="运算符" value={term.operator??'+'} options={['+','-','*','/','%'].map(op=>[op,op])}
          onChange={value=>editTerm(i,{operator:value as MathTerm['operator']})}/>}
        <NumericField value={term.value} onChange={value=>editTerm(i,{value})}/>
        {!!i&&<IconButton size={14} label="删除运算项" icon={X} onClick={()=>set({...c,terms:c.terms.filter((_,j)=>j!==i)})}/>}
      </div>)}
      <Button icon={Plus} onClick={()=>set({...c,terms:[...c.terms,{value:1,operator:'+'}]})}>添加运算项</Button>
      <Select label="比较方式" value={c.comparison} options={[['>=','大于等于'],['<=','小于等于'],['=','等于'],['<','小于'],['>','大于']]}
        onChange={comparison=>set({...c,comparison:comparison as typeof c.comparison})}/>
      <NumericField value={c.target} onChange={target=>set({...c,target})}/>
    </>:null}
  </div>
}
export function Conditions({entry:e,patch}:{entry:LoreEntry;patch:(part:Partial<LoreEntry>)=>void}){
  return <div className="stack">
    <Toggle label="作为必需条件" value={!!e.requireConditions} onChange={requireConditions=>patch({requireConditions})}
      help={e.requireConditions?'有触发词时需匹配触发词，并满足所有顶层条件。':'符合任一顶层条件或匹配触发词即可启用。可用 AND、OR、NOT 组合规则。'}/>
    {e.conditions.map((c,i)=><RuleRow key={i} rule={c} entry={e} depth={0}
      onChange={next=>patch({conditions:e.conditions.map((r,j)=>i===j?next:r)})}
      onDelete={()=>patch({conditions:e.conditions.filter((_,j)=>i!==j)})}/>)}
    <div className="row wrap">
      <Button icon={Plus} onClick={()=>patch({conditions:[...e.conditions,keyRule()]})}>新增条件</Button>
      <Button icon={Plus} onClick={()=>patch({conditions:[...e.conditions,{type:'and',children:[keyRule()]}]})}>新增条件组</Button>
    </div>
  </div>
}
