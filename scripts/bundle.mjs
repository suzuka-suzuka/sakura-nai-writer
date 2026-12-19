import {mkdir,readdir,readFile,writeFile} from 'node:fs/promises'
import {join,relative} from 'node:path'
import {zipSync,unzipSync} from 'fflate'

const contents={}
for(const entry of await readdir('dist',{recursive:true,withFileTypes:true})){
  if(!entry.isFile())continue
  const path=join(entry.parentPath,entry.name)
  const name=relative('dist',path).replaceAll('\\','/')
  if(name.includes('..')||name.startsWith('/')||name.startsWith('.'))throw new Error('Unexpected path '+name)
  contents[name]=new Uint8Array(await readFile(path))
}
const zip=zipSync(contents,{level:6})
const decoded=unzipSync(zip)
for(const name of Object.keys(contents))if(!Buffer.from(contents[name]).equals(decoded[name]))throw new Error('ZIP verification failed at '+name)
await mkdir('release',{recursive:true})
await writeFile('release/sakura-nai-writer-web.zip',zip)
console.log('Verified',Object.keys(contents).length,'files in release/sakura-nai-writer-web.zip',zip.length,'bytes')
