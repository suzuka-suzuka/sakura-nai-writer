import type { Condition, LoreEntry, MatchSource, MathTerm, NumericValue } from './types'
import { asArray, asNumber, asString, isRecord } from './utils'

export const sources:MatchSource[]=['story','memory','an','lore']
const operators=['+','-','*','/','%'] as const
const comparisons=['=','<','>','<=','>='] as const
const stringTests=['equals','includes','startswith','endswith'] as const
const numericVariables=['currentStep','characterCount','paragraphCount'] as const
function option<T extends string>(value:unknown,choices:readonly T[],fallback:T):T {
  return typeof value==='string'&&choices.includes(value as T)?value as T:fallback
}
const numeric=(v:unknown):NumericValue=>typeof v==='number'?v:option(v,numericVariables,'currentStep')

export function parseConditions(data:unknown,depth=0):Condition[]{
  if(depth>20)throw new Error('设定集条件嵌套超过 20 层，无法安全读取')
  const result:Condition[]=[]
  for(const raw of asArray(data)){
    if(!isRecord(raw))continue
    switch(raw.type){
      case 'true':result.push({type:'true'});break
      case 'not':{
        const [condition]=parseConditions([raw.condition],depth+1)
        if(condition)result.push({type:'not',condition})
        break
      }
      case 'and':case 'or':{
        const children=parseConditions(raw.children??raw.conditions,depth+1)
        result.push({type:raw.type,children})
        break
      }
      case 'lore':result.push({type:'lore',entryId:asString(raw.entryId)});break
      case 'random':result.push({type:'random',chance:asNumber(raw.chance,0,0,100)});break
      case 'storymode':result.push({type:'storymode',mode:raw.mode==='adventure'?'adventure':'normal'});break
      case 'model':result.push({type:'model',model:asString(raw.model)});break
      case 'key':{
        const list=asArray(raw.in).filter((v):v is MatchSource=>sources.includes(v as MatchSource))
        result.push({type:'key',key:asString(raw.key),range:asNumber(raw.range,1000,0,1e7),in:list.length?list:['story']})
        break
      }
      case 'string':result.push({type:'string',left:asString(raw.left),right:asString(raw.right),comparison:option(raw.comparison,stringTests,'equals')});break
      case 'equation':{
        const terms=asArray(raw.terms).filter(isRecord).map((t,i):MathTerm=>i?{operator:option(t.operator,operators,'+'),value:numeric(t.value)}:{value:numeric(t.value)})
        result.push({type:'equation',terms,target:numeric(raw.target),comparison:option(raw.comparison,comparisons,'=')})
        break
      }
    }
  }
  return result
}
export function remapReferences(condition:Condition,ids:Map<string,string>) {
  if(condition.type==='lore')condition.entryId=ids.get(condition.entryId)??condition.entryId
  if(condition.type==='not')remapReferences(condition.condition,ids)
  if(condition.type==='and'||condition.type==='or')condition.children.forEach(c=>remapReferences(c,ids))
}
// Native top-level conditions are alternatives to the entry's keys. Encode
// local "all keys" and "additional filters" as native logical groups.
export function nativeRules(e:LoreEntry){
  if((!e.requireConditions||!e.conditions.length)&&(!e.matchAll||e.keys.length<=1)){
    return {advancedConditions:e.conditions}
  }
  const keyRules:Condition[]=e.keys.map(key=>({type:'key',key,range:e.searchRange,in:e.nonStoryActivatable?sources:['story']}))
  const keyGroup:Condition={type:e.matchAll?'and':'or',children:keyRules}
  const children:Condition[]=[]
  if(!e.forceActivation&&e.keys.length)children.push(keyGroup)
  children.push(...e.conditions)
  const advancedConditions:Condition[]=e.requireConditions?[{type:'and',children}]:children
  return {advancedConditions,keys:[],forceActivation:e.requireConditions&&e.conditions.length?false:e.forceActivation,
    sakuraTrigger:{keys:e.keys,forceActivation:e.forceActivation}}
}
export interface RuleContext {
  text:Record<MatchSource,string>
  model:string
  adventure:boolean
  step:number
  active:Set<string>
  roll:(c:Condition)=>number
  match:(key:string,text:string)=>boolean
}
export function evaluateRule(c:Condition,ctx:RuleContext):boolean {
  switch(c.type){
    case 'true':return true
    case 'not':return !evaluateRule(c.condition,ctx)
    case 'and':return c.children.length>0&&c.children.every(item=>evaluateRule(item,ctx))
    case 'or':return c.children.some(item=>evaluateRule(item,ctx))
    case 'lore':return ctx.active.has(c.entryId)
    case 'random':return ctx.roll(c)*100<c.chance
    case 'model':return ctx.model===c.model
    case 'storymode':return ctx.adventure===(c.mode==='adventure')
    case 'key':{
      const terms=/^\$?\//.test(c.key)?[c.key]:c.key.split(/[,，]/).map(v=>v.trim()).filter(Boolean)
      return c.in.some(field=>{
        const value=ctx.text[field]
        return terms.some(term=>ctx.match(term,field==='story'&&c.range>0?value.slice(-c.range):value))
      })
    }
    case 'string':{
      const resolve=(s:string)=>s==='storyText'?ctx.text.story:s==='memoryText'?ctx.text.memory:s==='authorsNoteText'?ctx.text.an:s
      const left=resolve(c.left),right=resolve(c.right)
      if(c.comparison==='equals')return left===right
      if(c.comparison==='includes')return left.includes(right)
      if(c.comparison==='startswith')return left.startsWith(right)
      return left.endsWith(right)
    }
    case 'equation':{
      const numeric=(v:NumericValue)=>typeof v==='number'?v:v==='currentStep'?ctx.step:v==='paragraphCount'?ctx.text.story.split('\n').length:ctx.text.story.length
      const target=numeric(c.target)
      let value=0
      for(const [i,term] of c.terms.entries()){
        const part=numeric(term.value)
        if(!i)value=part
        else switch(term.operator){
          case '+':value+=part;break
          case '-':value-=part;break
          case '*':value*=part;break
          case '/':if(part!==0)value/=part;break
          case '%':if(part!==0)value%=part;break
        }
      }
      switch(c.comparison){
        case '=':return Math.abs(value-target)<Number.EPSILON
        case '<':return value<target
        case '>':return value>target
        case '<=':return value<=target
        case '>=':return value>=target
      }
    }
  }
}
