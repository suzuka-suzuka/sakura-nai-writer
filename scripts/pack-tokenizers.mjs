/**
 * Pack a checked-out MIT-licensed NovelAI/nai-js-tokenizer tokenizer_files
 * directory into static, compact, on-demand vocabularies. No network access.
 * Upstream revision 31555452cd29f1e2a531039aeb7dc2a92319ba2d.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const directory = process.argv[2]
if (!directory) throw new Error('Pass the path to tokenizer_files')
mkdirSync('public/tokenizers', {recursive:true})
for (const [name, source] of Object.entries({
  glm: 'glm45_tokenizer', llama: 'llama3nai_tokenizer', nerd: 'nerdstash_tokenizer_v2',
  gpt2:'gpt2_tokenizer',clio:'nerdstash_tokenizer',pile:'pile_tokenizer',genji:'genji_tokenizer',
})) {
  const { config, specialTokens, vocab, merges } = JSON.parse(readFileSync(join(directory, source+'.json'), 'utf8'))
  const tokens = []
  for (const [token, id] of Object.entries(vocab)) tokens[id] = token
  // The reference encoder uses the last rank for a given concatenation.
  const ranks = new Map()
  for (const [rank, [a,b]] of merges.entries()) ranks.set(vocab[a+b],rank)
  const order = [...ranks.entries()].sort((a,b)=>a[1]-b[1]).map(([id])=>id)
  if (order.some(id=>id==null) || tokens.some(x=>x==null)) throw new Error('Incomplete vocabulary')
  const packed = gzipSync(JSON.stringify({ split:config.splitRegex, specialTokens, tokens, order }), {level:9})
  writeFileSync('public/tokenizers/'+name+'.bin', packed)
  console.log(name, tokens.length, packed.byteLength)
}
