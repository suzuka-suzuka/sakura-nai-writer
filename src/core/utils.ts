export const uid = () => {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID()
  const a = crypto.getRandomValues(new Uint8Array(16))
  a[6] = (a[6] & 15) | 64
  a[8] = (a[8] & 63) | 128
  return Array.from(a,(n,i)=> ([4,6,8,10].includes(i)?'-':'') + n.toString(16).padStart(2,'0')).join('')
}
export const clamp = (value: number, min: number, max: number) => Math.max(min,Math.min(value,max))
export const asNumber = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? clamp(value,min,max) : fallback
export const asString = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback
export const isRecord = (data: unknown): data is Record<string,unknown> => !!data && typeof data === 'object' && !Array.isArray(data)
export const asArray = (data: unknown) => Array.isArray(data) ? data as unknown[] : []
export const errorText = (e: unknown) => e instanceof Error ? e.message : String(e)
export const normalize = (text: string) => text.replace(/\r\n?/g, '\n')
// Count non-whitespace code points without allocating one array item per
// character in long manuscripts. Only skip a high surrogate with a partner.
export const characterCount = (text: string) => text.replace(/\s+|[\ud800-\udbff](?=[\udc00-\udfff])/g,'').length
export const fmt = (v: number) => v.toLocaleString('zh-CN')
export const relativeTime = (date: number) => {
  const min = Math.max(0,Math.floor((Date.now()-date)/60000))
  if (min < 1) return '刚刚'
  if (min < 60) return min+' 分钟前'
  if (min < 1440) return Math.floor(min/60)+' 小时前'
  if (min < 10080) return Math.floor(min/1440)+' 天前'
  return new Date(date).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})
}
export function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  for (let i=0; i<bytes.length; i+=16384) binary+=String.fromCharCode(...bytes.subarray(i,i+16384))
  return btoa(binary)
}
export function base64ToBytes(input: string) {
  return Uint8Array.from(atob(input), c => c.charCodeAt(0))
}
export const unique = (texts: string[]) => [...new Set(texts.filter(Boolean))]
export const escaped = (s: string) => s.replace(/\\n/g,'\n').replace(/\\t/g,'\t')
export const human = (s: string) => s.replace(/\n/g,'\\n').replace(/\t/g,'\\t')
export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href=url
  a.download=filename.replace(/[\\/:*?"<>|]/g,'_')
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),30_000)
}
export function downloadJson(value: unknown, filename: string) {
  download(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}),filename)
}
