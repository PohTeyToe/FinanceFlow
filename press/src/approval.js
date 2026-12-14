import { evaluate } from '../engine/target/guard/index.js'
import facts from '../engine/target/guard/cases.json' with { type: 'json' }
import { settle } from '../engine/target/machine.js'

export const { examples, accounts, revision, perTransferLimit } = facts
const callerAccountIds = accounts.filter(a => a.owned && a.active).map(a => a.id)
export const byRef = ref => accounts.find(a => a.id === ref || a.accountNumber === ref)

export function draft(example) {
  const { fromAccount, toAccount, amount, memo } = example.proposal
  return { from:byRef(fromAccount), to:byRef(toAccount), amount:String(amount), memo, message:example.message }
}

export function verdict({from,to,amount,memo,message}) {
  return evaluate({
    request: {fromAccountId:from.id, toAccountId:to.id, amount, memo},
    callerAccountIds, destination:to, userMessage:message, perTransferLimit
  })
}

// One isolated, fictional wallet per experiment. The model cannot call this.
// The original trace ends before this sandbox. A retry reuses the signed details.
export function experiment(initial) {
  let snapshot, result, sent = 0, declined = false
  const opening = Math.round(Number(perTransferLimit)*100)
  function update(input) {
    sent = 0
    declined = false
    snapshot = structuredClone(input)
    const valid = /^\d{1,5}(?:\.\d{1,4})?$/.test(snapshot.amount)
    result = valid ? verdict(snapshot) : null
    return state()
  }
  function state() {
    const amount = result ? Math.round(Number(snapshot.amount)*100) : 0
    let events = [{amount, status:declined ? 'declined' : result?.allowed ? 'hold' : 'blocked',
      ref:0, key:'A', wallet:opening, till:0, rows:0}]
    if (sent) {
      const response = settle(opening, Array(sent).fill('A'+amount).join(','))
      events = response.split(';').map(line=>{
        const [status,ref,wallet,till,rows] = line.split(',')
        return {amount,status,key:'A',ref:+ref,wallet:+wallet,till:+till,rows:+rows}
      })
    }
    return {result, events, sent, opening, last:events.at(-1)}
  }
  function confirm() {
    if (declined || sent || !result?.allowed || !verdict(snapshot).allowed) return state()
    sent = 1
    return state()
  }
  function retry() {
    if (sent > 0 && sent < 10) sent++
    return state()
  }
  function reject() {
    if (!sent && result?.allowed) declined = true
    return state()
  }
  update(initial)
  return { update, state, confirm, reject, retry }
}
