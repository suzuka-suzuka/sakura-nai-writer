import type { UserScript } from '../scripts/model'

export type Origin = 'prompt' | 'user' | 'ai' | 'edit'
export type Run = { text: string; origin: Origin; style: number }
export type Change = { at: number; before: Run[]; after: Run[] }
export type SelectionRange = { from: number; to: number }
export type ToolKind = 'continue' | 'inline' | 'rewrite' | 'expand' | 'condense' | 'transform' | 'custom' | 'instruct'
export interface Operation extends SelectionRange {
  kind: ToolKind
  instruction?: string
  strength?: number
}
export type VersionKind = 'root' | 'edit' | 'format' | 'input' | 'generation' | 'alternative' | 'import'
export interface Version {
  id: string
  parent: string | null
  label: string
  kind: VersionKind
  at: number
  changes: Change[]
  preferred?: string
  operation?: Operation
  model?: string
  bookmark?: string
}
export interface Manuscript {
  runs: Run[]
  current: string
  nodes: Record<string, Version>
}

export type ModelId = string
export type Mode = 'story' | 'adventure'
export type ModelSwitchStrategy = 'smart' | 'keep' | 'independent'
export type Protocol = 'auto' | 'native' | 'completions'
export type Vocabulary = 'nerd' | 'llama' | 'glm' | 'gpt2' | 'clio' | 'pile' | 'genji'
export type Sampler = 'temperature' | 'top_k' | 'top_p' | 'tfs' | 'top_a' | 'typical_p' | 'cfg' | 'mirostat' | 'math1' | 'min_p'
export interface Sampling {
  max_length: number
  min_length: number
  temperature: number
  top_k: number
  top_p: number
  top_a: number
  typical_p: number
  min_p: number
  tail_free_sampling: number
  repetition_penalty: number
  repetition_penalty_range: number
  repetition_penalty_slope: number
  repetition_penalty_frequency: number
  repetition_penalty_presence: number
  repetition_penalty_default_whitelist: boolean
  phrase_rep_pen: 'off' | 'very_light' | 'light' | 'medium' | 'aggressive' | 'very_aggressive'
  cfg_scale: number
  cfg_uc: string
  mirostat_tau: number
  mirostat_lr: number
  math1_temp: number
  math1_quad: number
  math1_quad_entropy_scale: number
  math2_cubic: number
  order: { id: Sampler; enabled: boolean }[]
}
export type Preset = { id: string; name: string; model: string; parameters: Sampling; description: string }
export type Bias = {
  id: string
  phrases: string[]
  bias: number
  enabled: boolean
  ensureSequenceFinish: boolean
  generateOnce: boolean
  whenInactive: boolean
}
export type Placement = {
  prefix: string
  suffix: string
  tokenBudget: number
  reservedTokens: number
  budgetPriority: number
  trimDirection: 'trimTop' | 'trimBottom' | 'doNotTrim'
  insertionType: 'newline' | 'sentence' | 'token'
  maximumTrimType: 'newline' | 'sentence' | 'token'
  insertionPosition: number
}
export type NumericValue = number | 'currentStep' | 'characterCount' | 'paragraphCount'
export type MathTerm = { value:NumericValue; operator?:'+'|'-'|'*'|'/'|'%' }
export type MatchSource = 'story'|'memory'|'an'|'lore'
export type Condition =
  | { type:'true' }
  | { type:'key'; key:string; in:MatchSource[]; range:number }
  | { type:'lore'; entryId:string }
  | { type:'model'; model:string }
  | { type:'storymode'; mode:'normal'|'adventure' }
  | { type:'random'; chance:number }
  | { type:'string'; left:string; right:string; comparison:'equals'|'includes'|'startswith'|'endswith' }
  | { type:'equation'; terms:MathTerm[]; target:NumericValue; comparison:'='|'<'|'>'|'<='|'>=' }
  | { type:'and'|'or'; children:Condition[] }
  | { type:'not'; condition:Condition }
export interface LoreEntry {
  id: string
  displayName: string
  text: string
  keys: string[]
  searchRange: number
  enabled: boolean
  forceActivation: boolean
  nonStoryActivatable: boolean
  keyRelative: boolean
  category: string
  loreBiasGroups: Bias[]
  contextConfig: Placement
  conditions: Condition[]
  requireConditions: boolean
  matchAll: boolean
  notes: string
  hidden: boolean
  lastUpdatedAt: number
}
export type Category = {
  id:string; name:string; enabled:boolean; subcontext:boolean; contextConfig:Placement; header:string; bias:Bias[]
  useCategoryDefaults:boolean; defaultPlacement:Placement
}
export type Lorebook = { entries: LoreEntry[]; categories: Category[] }
export interface Ephemeral {
  id: string
  text: string
  startingStep: number
  delay: number
  duration: number
  repeat: boolean
  reverse: boolean
  contextConfig: Placement
}
export type BanGroup = { id:string; enabled:boolean; phrases:string[] }
export type ModelSettings = {
  preset:string
  basePreset?:string
  parameters:Sampling
  system?:string
  prefill?:string
  prefix?:string
  contextSize?:number
  dynamicPenaltyRange?:boolean
}
export type Direction = {
  model: ModelId
  preset: string
  /** Personal or built-in preset to restore after manual sampling changes. */
  basePreset?: string
  parameters: Sampling
  /** Per-model settings. An active entry preserves the values temporarily
   * replaced by the switch strategy until the user edits them. */
  modelPresets: Record<string, ModelSettings>
  prefix: string
  mode: Mode
  memory: string
  note: string
  genre: string
  tags: string
  author: string
  work: string
  system: string
  prefill: string
  placement: { story: Placement; memory: Placement; note: Placement }
  contextSize: number
  stop: string[]
  disabledStops?: string[]
  ban: string[]
  banEnabled?: boolean
  banGroups?: BanGroup[]
  banBrackets: boolean
  defaultBias: boolean
  preamble: boolean
  dynamicPenaltyRange: boolean
  bias: Bias[]
  ephemeral: Ephemeral[]
  lorebook: Lorebook
}
export interface StoryMeta {
  id: string
  title: string
  description: string
  cover: string
  favorite: boolean
  shelf: string
  created: number
  updated: number
  deleted: number
  revision: number
}
export interface Story extends StoryMeta {
  doc: Manuscript
  settings: Direction
  titles: string[]
  scripts?: UserScript[]
}
export interface StorySummary extends StoryMeta {
  preview: string
  characters: number
  mode: Mode
}
export type Shelf = { id: string; name: string; parent: string }
export type Library = { stories: StorySummary[]; shelves: Shelf[]; presets: Preset[] }
export type Theme = 'midnight' | 'ink' | 'paper' | 'custom'
export type Palette = {
  canvas: string; panel: string; inset: string; accent: string; text: string
  prompt: string; user: string; ai: string; edit: string
}
export type Preferences = {
  theme: Theme
  palette: Palette
  font: 'serif' | 'sans' | 'mono' | 'custom'
  customFont: string
  fontSize: number
  lineHeight: number
  paragraphGap: number
  width: number
  indent: boolean
  colorOrigins: boolean
  speech: 'none' | 'dialogue' | 'narration'
  showCover: boolean
  showInput: boolean
  typewriter: boolean
  spellcheck: boolean
  swapMenu: boolean
  swipePanels: boolean
  paragraphTools: boolean
  compact: boolean
  sort: 'updated' | 'created' | 'title' | 'characters'
  favoritesFirst: boolean
  model: string
  modelSwitchStrategy: ModelSwitchStrategy
  defaultPreset: string
  defaultModule: string
  loreModel: string
  lorePreset: string
  legacyLore: boolean
  stream: boolean
  sentenceEnd: boolean
  trim: boolean
  stopOnNewline: boolean
  alwaysScroll: boolean
  logprobs: number
  inlineProbabilities: boolean
  voice: string
  voiceSource: 'local' | 'v1' | 'v2'
  voiceSeed: string
  voiceFavorites: string[]
  voiceSpeed: number
  voicePitch: number
  autoSpeak: boolean
  speakInput: boolean
  speakComment: boolean
  readerMode:'off'|'automatic'|'always'
  readerChance:number
  readerAvatar:string
  readerPrompt:string
  clearReader:boolean
  hotkeys: Record<string,string>
}
export type Provider = 'sakura' | 'official' | 'custom'
export interface Endpoint {
  provider: Provider
  url: string
  protocol: Protocol
  nativeEncoding: 'text' | 'tokens'
  key: string
  remember: boolean
  models?: string[]
  tier?: number
  subscriptionActive?: boolean
  quota?: number
}
export type Alternative = { text: string; probability: number; id?: number }
export type Probability = { text: string; probability: number; alternatives: Alternative[] }
export interface ContextItem {
  id: string
  name: string
  status: string
  key: string
  text: string
  tokens: number
  original: number
  reserved: number
  priority: number
  included: boolean
  hidden?: boolean
}
export interface ContextReport {
  text: string
  tokens: number
  budget: number
  sourceTokens: number
  items: ContextItem[]
  active: string[]
  warnings: string[]
  skippedBans?: number
  redacted?: string
  biases?: {name:string;count:number;value:number}[]
}
export type Action = Operation | { kind: 'title' | 'comment' | 'lore' | 'summary' | 'brainstorm'; instruction?: string; selection?: string }
export type ContextInput = {
  settings: Direction
  text: string
  step: number
  action: Action
  budget?: number
  rollover?: number
  scriptNames?: string[]
  scriptPrompt?: string
}
export interface GenerationOptions {
  stream: boolean
  sentenceEnd: boolean
  stopOnNewline: boolean
  trim: boolean
  logprobs: number
}
export type RequestPlan = {
  route: string
  body: Record<string,unknown>
  context: ContextReport
  stops: string[]
  encoding: 'text' | 'tokens'
  vocab: Vocabulary
}
