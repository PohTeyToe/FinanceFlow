import { build } from 'vite'
import { writeFileSync,readFileSync,copyFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { prompts,example } from '../src/trials.js'

// One file for downstream CI, including the compiled Java. No npm install or network at runtime.
await build({
  publicDir:false,
  build:{
    emptyOutDir:false, target:'node22', ssr:'engine/cli.mjs',
    rollupOptions:{output:{entryFileNames:'transfer-check.mjs',inlineDynamicImports:true}}
  }
})
writeFileSync('dist/prompts.json',JSON.stringify(prompts(),null,2))
for (const file of ['action.cjs','action.yml','example.yml']) copyFileSync('action/'+file,'dist/'+file)
writeFileSync('dist/example.json',JSON.stringify(example(),null,2))
writeFileSync('dist/transfer-check.sha256',createHash('sha256').update(readFileSync('dist/transfer-check.mjs')).digest('hex')+'  transfer-check.mjs\n')
