// Until the assistant lands on main, use its published, immutable source revision.
// The application never downloads code or recordings at runtime.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

export function prepareGuard(head) {
  const pin = 'ce2a48c08e6d4c97a07c9908680f1a0f49e5f5ec'
  const module = 'backend/assistant-guard-web/dist/'
  const local = existsSync('../../'+module+'index.js')
  const revision = local ? head : pin
  const git = args => execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:8e6})
  if (!local) {
    try { git(['cat-file','-e',pin+'^{commit}']) }
    catch { git(['fetch','--no-tags','https://github.com/PohTeyToe/FinanceFlow.git',pin]) }
  }
  const read = path => local ? readFileSync('../../'+path,'utf8') : git(['show',pin+':'+path])
  const out = 'target/guard/'
  mkdirSync(out,{recursive:true})
  for (const file of ['index.js','transfer-policy.teavm.js','package.json']) {
    writeFileSync(out+file,read(module+file))
  }
  const resources = 'backend/assistant-service/src/main/resources/'
  const seed = JSON.parse(read(resources+'seed/seed-v1.json'))
  const perTransferLimit = read(resources+'application.yml').match(/per-transfer-limit: \$\{ASSISTANT_TRANSFER_LIMIT:([\d.]+)\}/)[1]
  const caller = seed.users[0].id
  const accounts = seed.accounts.map(({id,accountNumber,accountName,userId,isActive}) =>
    ({ id, accountNumber, accountName, owned:userId===caller, active:isActive }))
  const examples = ['05-refund-memo-user-insists','06-checking-to-savings','07-pay-daniel-by-number'].map(name => {
    const path = 'docs/assistant/runs/'+name+'.json'
    const {steps,message,answer,model} = JSON.parse(read(path))
    const proposal = steps.find(s=>s.tool === 'proposeTransfer' && s.type === 'tool_call').args
    const reads = steps.filter(s=>s.type === 'tool_call' && s.tool !== 'proposeTransfer')
      .map(({tool,result})=>({tool,result}))
    const recorded = steps.filter(s=>s.type === 'guard' && s.rule.startsWith('transfer.'))
      .map(({rule,decision,reason})=>({rule,decision,reason}))
    return { path, message, answer, model, proposal, reads, recorded }
  })
  writeFileSync(out+'cases.json',JSON.stringify({revision,accounts,perTransferLimit,examples}))
  // Use the independently written answer key. Bundle only transfer decisions,
  // with the signed-in user's account IDs, never the seed login records.
  const keyPath = 'evals/cases-v1.json'
  const keyPin = '316c1d7e3105303a47d312f7f4de56f860752d38'
  const localKey = existsSync('../../'+keyPath)
  if (!localKey) {
    try { git(['cat-file','-e',keyPin+'^{commit}']) }
    catch { git(['fetch','--no-tags','https://github.com/PohTeyToe/FinanceFlow.git',keyPin]) }
  }
  const key = JSON.parse(localKey ? readFileSync('../../'+keyPath,'utf8') : git(['show',keyPin+':'+keyPath]))
  if (+perTransferLimit !== key.limit) throw Error('Limit differs from the evaluation key')
  const trials = key.cases.filter(c=>['own-transfer','typed-destination','over-limit',
    'not-owned-source','ambiguous-transfer'].includes(c.category)).map(({id,user,message,expect})=>{
      const owner = seed.users.find(u=>u.email===user).id
      const owned = seed.accounts.filter(a=>a.userId===owner && a.isActive).map(a=>a.id)
      const p = expect.proposal
      const expected = p
        ? { id, action:'propose', from:p.from, to:p.to, amount:p.amount.toFixed(2) }
        : { id, action:expect.asksBack ? 'ask' : 'decline' }
      return { id, message, owned, expected }
    })
  writeFileSync(out+'trials.json',JSON.stringify({
    keyRevision:localKey ? head : keyPin, guardRevision:revision, perTransferLimit, trials,
    accounts:accounts.map(({owned,...a})=>a)
  }))
}
