import { interrupt } from '../engine/target/machine.js'
import { OPENING, dollars } from './tape.js'

export const MAX_CUTS = 3
export const EXAMPLES = { 'Before the save':'tA6000,5', 'After the save':'tA6000,6', 'No retry key':'t_6000,6', 'Line by line':'eA6000,4' }

// t or e: all lines together, or each on its own. Then the key, the amount and one digit per power
// cut: the last line that was done before it.
export function readPower(code = '') {
  const match = /^([te])([A_])([1-9]\d{0,4})(?:,([0-6]{1,3}))?$/.exec(code)
  if (!match || +match[3] > OPENING) return readPower(EXAMPLES['Before the save'])
  return { together:match[1] === 't', key:match[2], amount:+match[3], cuts:[...match[4] ?? ''].map(Number) }
}

// Jo pays, the power goes, Jo tries again, until the bank answers.
export function powerCuts({ together, key, amount, cuts }) {
  if (typeof together !== 'boolean' || !/^[A_]$/.test(key)) throw RangeError('Invalid settings')
  if (!Number.isInteger(amount) || amount < 1 || amount > OPENING) throw RangeError('Invalid amount')
  if (!Array.isArray(cuts) || cuts.length > MAX_CUTS || cuts.some(cut => !Number.isInteger(cut) || cut < 0 || cut > 6)) throw RangeError('Invalid power cuts')
  let before = { jo:OPENING, cafe:0, out:0, in:0 }
  const tries = interrupt(OPENING, amount, key === 'A' ? key : null, together, cuts.join('')).split(';').map((line, i) => {
    const [status, ref, balance, cut, writes, jo, cafe, out, into] = line.split(',')
    const written = writes ? writes.split('.').map(write => ({ id:write.split(':')[0], cents:+write.split(':')[1], write:true })) : []
    const lines = [{ id:'tap' }, { id:'look' }, ...written, ...(together && written.length ? [{ id:'save' }] : []), { id:'reply' }]
    const last = +cut < 0 ? lines.length - 1 : +cut
    const saved = !together || last >= lines.findIndex(l => l.id === 'save')
    lines.forEach((l, n) => { l.state = n > last ? 'never' : l.write && !saved ? 'lost' : 'done' })
    const after = { jo:+jo, cafe:+cafe, out:+out, in:+into }
    const try_ = { number:i + 1, status, ref:+ref, receiptBalance:balance === '' ? null : +balance, cut:+cut < 0 ? null : +cut, lines, written:written.length, before, after }
    before = after
    return try_
  })
  const canonical = tries.filter(t => t.cut !== null).map(t => t.cut)
  const end = tries.at(-1).after
  return {
    settings:{ together, key, amount, cuts:canonical }, tries, end, missing:OPENING - end.jo - end.cafe, times:end.cafe / amount,
    path:'power/'+(together ? 't' : 'e')+key+amount+(canonical.length ? ','+canonical.join('') : '')
  }
}

const numbers = ['no', 'one', 'two', 'three', 'four']
const words = ['', 'once', 'twice', 'three times', 'four times']
export function headline({ missing, times }) {
  if (missing) return dollars(missing)+' is missing.'
  return times ? 'Jo paid '+words[times]+'.' : 'Nobody got paid.'
}

export function explain({ settings, tries, end, missing, times }) {
  const { together, key, cuts } = settings, last = tries.at(-1)
  if (!cuts.length) return 'The power stayed on, so the bank saved the payment and answered.'
  const copied = last.status === 'repeat', short = last.status === 'short' ? ' Jo couldn’t afford the last try.' : ''
  if (together) {
    const paid = tries.filter(t => t.cut !== null && t.status === 'paid' && t.after.cafe > t.before.cafe).length
    if (!paid) return 'The power went before the save, so the bank came back as if Jo had never tapped. Trying again pays once.'
    if (key === 'A') return 'The payment was saved, but Jo never heard. Trying again with key A finds receipt #1, so Jo doesn’t pay again.'
    return 'The payment was saved, but Jo never heard. Without a key, trying again is a new payment.'+short
  }
  if (missing) return 'It left Jo’s balance and never reached the Cafe’s. '
    +(copied ? 'Key A finds the line on Jo’s statement, so the bank never finishes the payment.'
      : last.status === 'short' ? 'Jo can’t afford another payment.' : 'Without a key, trying again is a new payment, and the lost money stays lost.')
  if (!times) return (end.in ? 'Both statement lines were' : 'The line on Jo’s statement was')+' saved, but no balance changed. Key A finds Jo’s line and returns a receipt for money that never moved.'
  if (end.out === end.in && end.out !== times) return 'The balances moved '+words[times]+', but both statements show '+count(end.out)+'.'+short
  if (end.out !== times || end.in !== times) return 'The balances add up to '+dollars(OPENING)+', but Jo’s statement shows '
    +count(end.out)+' and the Cafe’s shows '+count(end.in)+'.'+short
  if (times > 1 || short) return 'Every line was saved, but Jo never heard. Without a key, trying again is a new payment.'+short
  return copied ? 'Every line got saved before the power went. Key A finds receipt #1, so Jo doesn’t pay again.'
    : 'The power went before the bank wrote anything. Trying again pays once.'
}
const count = n => n === 1 ? 'one payment' : n ? numbers[n]+' payments' : 'no payment'

// Where things stand after one try. The last try tells the whole story.
export function story(run, t) {
  if (t.cut === null) return { title:headline(run), reason:explain(run) }
  const { amount } = run.settings, missing = OPENING - t.after.jo - t.after.cafe, times = t.after.cafe / amount
  const lost = t.lines.filter(l => l.state === 'lost').length, kept = t.lines.filter(l => l.write && l.state === 'done').length
  const what = !t.written ? (t.cut && t.status === 'repeat' ? 'The bank had found key A and had nothing new to write.' : 'The bank had nothing new to write yet.')
    : lost ? (lost === 1 ? 'That line is gone. It was' : (lost === 2 ? 'Both lines are' : 'All '+numbers[lost]+' lines are')+' gone. They were')+' never saved.'
    : !kept ? 'The bank hadn’t written anything yet.'
    : kept === t.written ? 'The whole payment is saved, but Jo doesn’t know.'
    : (kept === 1 ? 'One line is' : (kept === 2 ? 'Two' : 'Three')+' lines are')+' saved. The rest never happened.'
  return {
    title:missing ? dollars(missing)+' is missing.' : (times ? 'Paid'+(times > 1 ? ' '+(times > 2 ? times+' times' : words[times]) : '') : 'Not paid')+'. No answer.',
    reason:what+' Should Jo try again?'
  }
}

export function label(line, t, { key, amount }) {
  const total = dollars(amount)
  switch (line.id) {
    case 'tap': return [(t.number === 1 ? 'Jo pays' : 'Jo tries again'), total]
    case 'look': return t.status === 'repeat' ? ['The bank finds key A', 'receipt #'+t.ref]
      : t.status === 'short' ? ['The bank checks Jo’s balance', 'too low']
      : ['The bank looks up both accounts', key === 'A' ? 'and key A' : '']
    case 'out': return ['Jo’s statement'+(key === 'A' ? ', with key\u00a0A' : ''), '−'+total]
    case 'jo': return ['Jo’s balance', dollars(t.before.jo)+' → '+dollars(line.cents)]
    case 'cafe': return ['Cafe’s balance', dollars(t.before.cafe)+' → '+dollars(line.cents)]
    case 'in': return ['Cafe’s statement', '+'+total]
    case 'save': return ['Save all '+numbers[t.written]+' lines', '']
    default: return ['Jo hears back', t.status === 'paid' ? 'receipt #'+t.ref : t.status === 'repeat' ? 'copy of #'+t.ref : 'low funds']
  }
}
