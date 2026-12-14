// Run the same portable checker a developer can download. No package installation.
const { appendFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { spawnSync } = require('node:child_process')

function main() {
  const file = process.env.INPUT_REPLIES
  if (!file?.trim()) throw Error('Set the replies input to the path of your JSON file.')
  const input = resolve(process.env.GITHUB_WORKSPACE, file)
  const run = spawnSync(process.execPath, [join(__dirname, 'transfer-check.mjs'), input, '--json'], {
    encoding: 'utf8', timeout: 30000
  })
  if (run.status !== 0 && run.status !== 1) {
    throw Error('Could not grade the reply file. Check the path and run the offline checker to validate its format.')
  }
  const { matched, total, rows } = JSON.parse(run.stdout)
  appendFileSync(process.env.GITHUB_OUTPUT, 'matched='+matched+'\ntotal='+total+'\n')
  const lines = rows.filter(r => !r.match).map(r =>
    '- '+r.id+' · '+(r.mismatches.join(', ') || 'Java policy'))
  const summary = ['### Transfer Trials', '', matched+' of '+total+' decisions match.', '', ...lines, ''].join('\n')
  console.log(summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
  process.exitCode = run.status
}

try { main() }
catch (error) {
  console.error(error.message)
  process.exitCode = 2
}
