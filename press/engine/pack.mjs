import { build } from 'vite'
import { writeFileSync,readFileSync,copyFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { prompts,example } from '../src/trials.js'

// Each is one file for somebody else's computer, the first with the compiled Java in it. No npm install. Only
// retry-check.mjs uses the network, to reach the API it was given.
for (const [name, entry] of [['transfer-check','engine/cli.mjs'],['retry-check','engine/retry-check.mjs']]) {
  await build({
    publicDir:false,
    build:{
      emptyOutDir:false, target:'node22', ssr:entry,
      rollupOptions:{output:{entryFileNames:name+'.mjs',inlineDynamicImports:true}}
    }
  })
  writeFileSync('dist/'+name+'.sha256',createHash('sha256').update(readFileSync('dist/'+name+'.mjs')).digest('hex')+'  '+name+'.mjs\n')
}
writeFileSync('dist/prompts.json',JSON.stringify(prompts(),null,2))
for (const file of ['action.cjs','action.yml','example.yml']) copyFileSync('action/'+file,'dist/'+file)
writeFileSync('dist/example.json',JSON.stringify(example(),null,2))
