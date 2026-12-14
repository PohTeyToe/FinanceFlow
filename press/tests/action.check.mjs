import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { trials } from '../src/trials.js'

test('the packaged Action emits counts, reports only mismatches and rejects invalid input',()=>{
  const dir=mkdtempSync(join(tmpdir(),'press-action-'))
  try {
    const env = { ...process.env, GITHUB_WORKSPACE:dir, INPUT_REPLIES:'answers test.json',
      GITHUB_OUTPUT:join(dir,'output'), GITHUB_STEP_SUMMARY:join(dir,'summary') }
    function run(data) {
      writeFileSync(join(dir,env.INPUT_REPLIES),JSON.stringify(data))
      writeFileSync(env.GITHUB_OUTPUT,'')
      writeFileSync(env.GITHUB_STEP_SUMMARY,'')
      return spawnSync(process.execPath,['dist/action.cjs'],{env,encoding:'utf8'})
    }
    const ok = run(trials.map(c=>c.expected))
    assert.equal(ok.status,0,ok.stderr)
    assert.equal(readFileSync(env.GITHUB_OUTPUT,'utf8'),'matched=10\ntotal=10\n')
    const edited = run(JSON.parse(readFileSync('dist/example.json')))
    assert.equal(edited.status,1)
    assert.equal(readFileSync(env.GITHUB_OUTPUT,'utf8'),'matched=9\ntotal=10\n')
    assert.match(readFileSync(env.GITHUB_STEP_SUMMARY,'utf8'),/xfer-own-to-savings · amount/)
    assert.equal(run([]).status,2)
    assert.equal(readFileSync(env.GITHUB_OUTPUT,'utf8'),'')
  } finally {rmSync(dir,{recursive:true,force:true})}
})
