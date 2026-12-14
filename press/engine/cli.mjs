import { readFileSync, statSync } from 'node:fs'
import { prompts, example, grade } from '../src/trials.js'

try {
  const arg = process.argv[2]
  if (arg==='--prompts') console.log(JSON.stringify(prompts(),null,2))
  else if (arg==='--example') console.log(JSON.stringify(example(),null,2))
  else if (!arg || arg==='--help') {
    console.log('node transfer-check.mjs --prompts | --example | replies.json [--json]')
    if (!arg) process.exitCode = 2
  } else {
    if (statSync(arg).size>64000) throw Error('File exceeds 64 KB.')
    const report=grade(JSON.parse(readFileSync(arg,'utf8')))
    if (process.argv.includes('--json')) console.log(JSON.stringify(report,null,2))
    else {
      for (const r of report.rows) {
        const verdict = r.policy ? (r.policy.allowed?'proposal allowed':'proposal blocked') : 'no proposal'
        console.log(r.id+'  '+(r.match?'match':'mismatch: '+(r.mismatches.join(', ') || 'policy'))+'  '+verdict)
      }
      console.log(report.matched+'/'+report.total+' decisions match the answer key and policy.')
    }
    if (report.matched!==report.total) process.exitCode=1
  }
} catch (err) {
  console.error(err instanceof SyntaxError ? 'Expected a JSON array of decisions.' : err.message)
  process.exitCode=2
}
