import type { Vocabulary } from './types'

export const GLM = 'glm-4-6'
export const XIALONG = 'xialong-v1'
export const ERATO = 'llama-3-erato-v1'
export const KAYRA = 'kayra-v1'
export const EUTERPE = 'euterpe-v2'
export const SIGURD = '6B-v4'
export const OFFICIAL = 'https://text.novelai.net'
export const models = [
  { id: GLM, name: 'GLM-4.6', description: '多语言写作，适合中文故事与指令' },
  { id: XIALONG, name: 'Xialong', description: '夏龙 · 长篇故事与风格续写' },
  { id: ERATO, name: 'Erato', description: 'Llama 3 · 英文叙事与细节描写' },
  { id: KAYRA, name: 'Kayra', description: 'Nerdstash V2 · 故事、指令与文字冒险' },
  { id: EUTERPE, name: 'Euterpe · 旧版', description: '旧版模型 · 2,048 Token，取决于服务支持情况' },
  { id: SIGURD, name: 'Sigurd · 旧版', description: '旧版模型 · 2,048 Token，取决于服务支持情况' },
]
export const modelName = (id: string) => models.find(m=>m.id===id)?.name ?? id
export const validModel = (id: string) => /^[A-Za-z0-9][\w.:/-]{0,127}$/.test(id) && !Object.hasOwn(Object.prototype,id)
export function vocabulary(id:string):Vocabulary {
  if(/^(glm|xialong)/i.test(id))return 'glm'
  if(/erato|llama-?3/i.test(id))return 'llama'
  if(/^(euterpe|sigurd|6b|2\.7b|genji-python)(-|$)/i.test(id))return 'gpt2'
  if(/^genji(-|$)/i.test(id))return 'genji'
  if(/^krake(-|$)/i.test(id))return 'pile'
  if(/^clio(-|$)/i.test(id))return 'clio'
  return 'nerd'
}
export const modern = (id: string) => vocabulary(id)==='glm'
export const legacy = (id:string) => ['gpt2','genji','pile'].includes(vocabulary(id))
