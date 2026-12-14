import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync,writeFileSync,mkdtempSync,copyFileSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { trials } from '../src/trials.js'

test('a lone copy of the downloaded checker grades files offline and returns distinct exit codes',()=>{
  const dir = mkdtempSync(join(tmpdir(),'transfer-trials-'))
  try {
    copyFileSync('dist/transfer-check.mjs',join(dir,'check.mjs'))
    const call=(...args)=>spawnSync(process.execPath,['check.mjs',...args],{cwd:dir,encoding:'utf8'})
    for (const name of ['prompts','example']) {
      const res=call('--'+name)
      assert.equal(res.status,0,res.stderr)
      assert.deepEqual(JSON.parse(res.stdout),JSON.parse(readFileSync('dist/'+name+'.json')))
    }
    writeFileSync(join(dir,'answers.json'),JSON.stringify(trials.map(c=>c.expected)))
    assert.equal(call('answers.json').status,0)
    writeFileSync(join(dir,'answers.json'),call('--example').stdout)
    const result=call('answers.json','--json')
    assert.equal(result.status,1)
    assert.equal(JSON.parse(result.stdout).matched,trials.length-1)
    writeFileSync(join(dir,'answers.json'),'[]')
    assert.equal(call('answers.json').status,2)
  } finally { rmSync(dir,{recursive:true,force:true}) }
})
