import { appendFile, readdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

// Vite collects app licenses, but the optional script VM is bundled only
// into a worker. Include the licenses shipped with its runtime, too.
const workerDeps=['quickjs-emscripten-core','@jitl/quickjs-wasmfile-release-sync','@jitl/quickjs-ffi-types',
  'sucrase','ts-interface-checker','lines-and-columns','@jridgewell/gen-mapping','@jridgewell/resolve-uri',
  '@jridgewell/sourcemap-codec','@jridgewell/trace-mapping']
for(const name of workerDeps){
  const root=join('node_modules',name)
  const info=JSON.parse(await readFile(join(root,'package.json'),'utf8'))
  const license=await readFile(join(root,'LICENSE'),'utf8')
  await appendFile('dist/THIRD-PARTY-LICENSES.md','\n\n## '+name+' - '+info.version+'\n\n'+license+'\n')
}

// Only known, public static assets are eligible. Never cache an API fetch,
// third-party URL, authenticated response, or a user's generated data.
const files=(await readdir('dist',{recursive:true,withFileTypes:true})).filter(d=>d.isFile())
  .map(d=>join(d.parentPath,d.name).replaceAll('\\','/').replace(/^dist\//,''))
  .filter(name=>/^(?:assets\/[^/]+\.(?:css|js|wasm)|covers\/[^/]+\.webp|tokenizers\/[^/]+\.bin|index\.html|sakura\.svg|manifest\.webmanifest)$/.test(name)).sort()
if(!files.includes('index.html')||!files.some(name=>name.endsWith('.wasm'))||
  !['glm','llama','nerd','gpt2','clio','pile','genji'].every(name=>files.includes('tokenizers/'+name+'.bin')))
  throw new Error('Incomplete static assets')
const hash=createHash('sha256')
const template=await readFile('scripts/offline-worker.js','utf8')
hash.update(template)
for(const file of files)hash.update(file).update(await readFile(join('dist',file)))
const version=hash.digest('hex').slice(0,18)
const output=template.replace('/*VERSION*/',version).replace('[] /*ASSETS*/',JSON.stringify(files))
await writeFile('dist/sw.js',output)
console.log('Offline assets:',files.length)
