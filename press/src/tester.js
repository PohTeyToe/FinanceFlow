import { probe } from '../engine/target/machine.js'
import { OPENING, readEvents } from './tape.js'
import { PARTS } from './parts.js'
import { CHECKS, TAPS, isResult, judge } from './tester-rules.js'

// Parts' three, and the one that looks at what a used key paid for.
const { l, r, k } = PARTS
export const PIECES = { l, r, c:{ name:'Compare the request' }, k }
export const EXAMPLES = { FinanceFlow:'0', 'Looks first':'lk', 'Trusts the key':'c', 'Never looks':'lrk' }
const PAY = 6000, MORE = 6100

// A bank by the parts that are out, or what somebody's own API got.
export function readTester(code = '') {
  const [, counted, result] = /^(money|receipts)\.(\w+)$/.exec(code) ?? []
  if (counted && isResult(counted, result)) return { counted, result }
  return { out:/^(?=[lrck])l?r?c?k?$/.test(code) ? code : code === '0' ? '' : EXAMPLES['Looks first'] }
}

// What each answer looks like over HTTP.
const status = { paid:201, repeat:201, conflict:409, short:400, error:500 }
export function testBank(out) {
  if (!/^l?r?c?k?$/.test(out)) throw RangeError('Invalid bank')
  const send = (amounts, atOnce) => {
    const tape = amounts.map(amount => ({ amount, key:'A' }))
    return readEvents(probe(OPENING, tape.map(({ key, amount }) => key+amount).join(','), out, atOnce), tape)
  }
  const tapes = { again:send([PAY, PAY], 0), race:send(Array(TAPS + 1).fill(PAY), TAPS), edit:send([PAY, MORE], 0) }
  const checks = Object.entries(tapes).map(([check, events]) => {
    const replies = events.map(event => ({ status:status[event.status], receipt:event.ref || null }))
    const moved = events.filter(event => event.status === 'paid').length
    return { check, events, replies, moved, letter:judge(check, replies, moved) }
  })
  return { out, checks, counted:'money', result:checks.map(check => check.letter).join(''), path:'tester/'+(out || '0') }
}
export const someones = ({ counted, result }) => ({ checks:Object.keys(CHECKS).map((check, i) => ({ check, letter:result[i] })), counted, result, path:'tester/'+counted+'.'+result })

export function story({ counted, result }, out) {
  const [again, race, edit] = result
  if (again === 't') return { title:'It pays twice.', reason:'The same key pays again, even one at a time.' }
  if (race === 't') return { title:'It pays twice.', reason:again === 'k' ? 'One at a time it looks fine. Five at once get past it.' : 'Five at once get past it.' }
  if (again === 'd' || race === 'd') return { title:'Two receipts for one key.', reason:'That’s two payments, unless it puts a new number on every answer. Nobody counted the money.' }
  if (edit === 't') return { title:'One key, two payments.', reason:'Change the amount and a used key pays again.' }
  if (again === 'n' || race === 'n') return { title:'The receipts don’t add up.', reason:'The balance moved once, but one key got more than one receipt.' }
  if (edit === 'd') return { title:'One key, two receipts.', reason:'Change the amount and a used key gets another receipt. Nobody counted the money.' }
  if (counted === 'receipts' && /[^k]/.test(result)) return { title:'A confusing answer.', reason:'Whoever tries again can’t tell what was paid. Nobody counted the money.' }
  if (again !== 'k' || race !== 'k') return { title:'Right money, wrong answer.', reason:'It pays once. But whoever tries again can’t tell that it did.' }
  if (edit !== 'k') return { title:'Right money, wrong answer.', reason:edit === 'm' ? 'A used key with a new amount gets a yes, and nobody gets the new amount.' : 'It won’t pay a used key again, but it can’t say why.' }
  return { title:'It passes.', reason:counted === 'receipts' ? 'One key, one receipt, however it’s sent. Nobody counted the money.' : out ? 'The part that’s out is a spare. These checks can’t see that it’s gone.' : 'Try again, tap fast or change the amount. It pays once.' }
}
