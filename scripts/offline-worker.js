const scope=self.registration.scope
const prefix='SakuraWriter:'+scope+':'
const version=prefix+'/*VERSION*/'
const assets=new Set(([] /*ASSETS*/).map(file=>new URL(file,scope).href))
const index=new URL('index.html',scope).href

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(version)
    const requests=[...assets].map(url=>new Request(url,{credentials:'omit',cache:'reload',redirect:'error'}))
    await cache.addAll(requests)
  })())
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const previous=(await caches.keys()).filter(name=>name.startsWith(prefix)&&name!==version)
    await Promise.all(previous.map(name=>caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET'||request.headers.has('Authorization')||request.headers.has('Range'))return
  const url=new URL(request.url)
  if(url.origin!==self.location.origin)return
  let key=url.href
  if(request.mode==='navigate'){
    url.search=''
    url.hash=''
    if(url.href!==scope&&url.href!==index)return
    key=index
  }
  if(!assets.has(key))return
  event.respondWith(caches.open(version).then(cache=>cache.match(key)).then(hit=>hit||fetch(request)))
})
