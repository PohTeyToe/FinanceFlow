import { cross } from '../engine/target/machine.js'
import { OPENING, dollars } from './tape.js'

export const EXAMPLES = { 'Taking turns':'t6000.4000,jsjjss', 'Stuck':'o6000.4000,jsjs', 'No locks':'n6000.4000,jsjsjs' }
const names = { j:'Jo', s:'Sam' }

// t, o or n: today's order, the payer's own account first, or no locks. Then Jo's amount, Sam's amount and
// one letter per step: whose payment moves. b is the bank ending a deadlock, always after four steps.
const TAPE = /^(?:[js]{0,8}|[js]{4}b[js]{0,4})$/
export function readLocks(code = '') {
  const match = /^([ton])([1-9]\d{0,4})\.([1-9]\d{0,4})(?:,([jsb]{1,9}))?$/.exec(code)
  if (!match || !TAPE.test(match[4] ?? '') || +match[2] > OPENING || +match[3] > OPENING) return readLocks(EXAMPLES['Taking turns'])
  return { order:match[1], jo:+match[2], sam:+match[3], tape:match[4] ?? '' }
}

const read = value => value === '' ? null : +value
const payment = (turns, waitsFor, receipt, jo, sam) => {
  const [ref, balance] = receipt ? receipt.split(':').map(Number) : [null, null]
  const waits = +waitsFor < 0 ? null : 'js'[+waitsFor]
  // The step it waits for isn't done yet.
  return { done:+turns - (waits ? 1 : 0), waits, ref, receiptBalance:balance, read:{ j:read(jo), s:read(sam) } }
}
const start = { who:null, event:'start', saved:{ j:OPENING, s:OPENING }, holder:{ j:null, s:null },
  j:payment(0, -1, '', '', ''), s:payment(0, -1, '', '', '') }

// The moment before PostgreSQL ends a deadlock: `who` has just started to wait too.
function deadlock(before, who) {
  const other = who === 'j' ? 's' : 'j', waits = [...'js'].find(account => before.holder[account] === other)
  return { ...before, who, event:'d', [who]:{ ...before[who], waits } }
}

// What everyone has after each step. The first moment is before anybody moved.
export function crossing({ order, jo, sam, tape }) {
  if (!/^[ton]$/.test(order) || !TAPE.test(tape)) throw RangeError('Invalid steps')
  if ([jo, sam].some(cents => !Number.isInteger(cents) || cents < 1 || cents > OPENING)) throw RangeError('Invalid amount')
  const play = letters => [start, ...(cross(OPENING, jo, sam, order, letters) || '').split(';').filter(Boolean).map(line => {
    const [who, event, joSaved, joHolder, samSaved, samHolder, ...rest] = line.split(',')
    return { who, event, saved:{ j:+joSaved, s:+samSaved }, holder:{ j:joHolder || null, s:samHolder || null },
      j:payment(...rest.slice(0, 5)), s:payment(...rest.slice(5)) }
  })]
  const [letters, after] = tape.split('b')
  let moments = play(letters)
  // The engine cancels a payment in the same step that closes the circle. Here that's a step of its own.
  const cancel = moments.findIndex(m => m.event === 'c')
  if (cancel > 0) {
    const before = moments.slice(0, cancel), steps = before.slice(1).map(m => m.who).join('')+moments[cancel].who
    moments = [...before, deadlock(before.at(-1), moments[cancel].who), ...(after === undefined ? [] : play(steps+after).slice(cancel))]
  } else if (after !== undefined) return crossing({ order, jo, sam, tape:letters+after })
  const steps = moments.slice(1).map(m => m.event === 'c' ? 'b' : m.who).join(''), end = moments.at(-1)
  const finished = !!(end.j.ref && end.s.ref), stuck = moments.some(m => m.event === 'd')
  const right = { j:OPENING - jo + sam, s:OPENING + jo - sam }
  return { settings:{ order, jo, sam, tape:steps }, moments, end, finished, stuck,
    wrong:finished && (end.saved.j !== right.j || end.saved.s !== right.s),
    path:'locks/'+order+jo+'.'+sam+(steps && ','+steps) }
}

export const canMove = (moment, who) => !moment[who].ref && !moment[who].waits

// The step that cancelled someone's payment, for as long as they haven't paid again.
export function cancelledAt({ moments }, index, who) {
  while (index && moments[index].who !== who) index--
  return moments[index].event === 'c' ? index : null
}

// Every order the steps can go in. An order that gets stuck ends there.
export function everyOrder(settings) {
  const runs = []
  const follow = tape => {
    const run = crossing({ ...settings, tape })
    if (run.finished || run.stuck) return runs.push(run)
    for (const who of 'js') if (canMove(run.end, who)) follow(tape + who)
  }
  follow('')
  return runs
}
export function tally({ order }, runs) {
  const bad = runs.filter(run => run.stuck || run.wrong).length
  return runs.length+' ways it can go. '+(bad || 'None')+(order === 'n' ? ' go wrong.' : ' get stuck.')
}

// What a payment does, step by step. Today both of them start with Jo's account.
export function steps({ order, jo, sam }, who) {
  const first = order === 'o' ? who : 'j', second = first === 'j' ? 's' : 'j', verb = order === 'n' ? 'Read ' : 'Lock '
  const account = which => verb+names[which]+'’s '+(order === 'n' ? 'balance' : 'account')
  return [account(first), account(second), 'Move '+dollars(who === 'j' ? jo : sam)+' and save']
}

export function story(run, index) {
  const { order, jo, sam } = run.settings, m = run.moments[index], amounts = { j:dollars(jo), s:dollars(sam) }
  if (!index) return { title:'Who goes first?', reason:'Jo pays Sam '+amounts.j+' and Sam pays Jo '+amounts.s+', at the same time. You decide whose payment takes the next step.' }
  const { who } = m, other = who === 'j' ? 's' : 'j', name = names[who], rival = names[other]
  if (m.j.ref && m.s.ref) return ending(run, m, who, other, amounts)
  if (m.event === 'd') return { title:'They got stuck.', reason:'Each payment has locked the account the other one needs. Both wait, and neither can go on.' }
  if (m.event === 'c') return { title:name+' gets an error.', reason:'After a second the bank cancelled '+name+'’s payment. That opened its lock, so '+rival+'’s can go on. Nothing has been paid yet.' }
  if (m.event === 'w') return { title:name+' waits.', reason:rival+'’s payment has '+names[m[who].waits]+'’s account locked'+(m.holder[m[who].waits === 'j' ? 's' : 'j'] === who ? ', and next it needs '+name+'’s.' : ' until it saves.') }
  if (m.event === 'p') return { title:name+' paid.', reason:order === 'n' ? 'It wrote both balances. '+rival+'’s payment '+(m[other].done ? 'still goes by what it read before.' : 'hasn’t read anything yet.')
    : 'Saving opened both locks'+(m[other].done ? ', so '+rival+'’s payment goes on.' : cancelledAt(run, index, other) ? '. '+rival+' still has to pay again.' : '. '+rival+'’s payment is next.') }
  const both = m[who].done === 2, account = names[order === 'o' ? who : 'j']
  if (order === 'n') return both ? { title:name+' read both.', reason:'Next it works out new balances from these two numbers, even if they’ve changed since.' }
    : { title:name+' read one balance.', reason:'Jo’s, and it says '+dollars(m[who].read.j)+'. '+(m[other].ref ? rival+'’s payment is already saved.' : 'Nothing stops '+rival+'’s payment from changing it.') }
  return both ? { title:name+' has both locks.', reason:'Now it can move the money. Nobody else can change either account.' }
    : { title:name+' has one lock.', reason:name+'’s payment has '+account+'’s account. It needs '+names[account === 'Jo' ? 's' : 'j']+'’s too before it can move any money.' }
}

// Both payments went through. `last` saved last, and without locks that's whose numbers stand.
function ending({ settings, moments }, m, last, first, amounts) {
  const name = names[last], rival = names[first], total = m.saved.j + m.saved.s
  if (settings.order !== 'n') {
    const lost = names[moments.find(moment => moment.event === 'c')?.who]
    if (lost) return { title:'Both paid in the end.', reason:'The bank cancelled '+lost+'’s first try, so '+lost+' had to pay again.' }
    if (settings.order === 'o') return { title:'Both paid. Lucky.', reason:'One payment got both locks before the other one had any. Real payments can’t count on that.' }
    return { title:'Both paid.', reason:moments.some(moment => moment.event === 'w') ? 'Whoever locks Jo’s account first also gets Sam’s. The other one waits its turn.' : 'One was done before the other one started.' }
  }
  // Which of the two accounts it read before the first payment was saved.
  const stale = { j:m[last].read.j === OPENING, s:m[last].read.s === OPENING }
  if (!stale.j && !stale.s) return { title:'Both paid. Lucky.', reason:name+'’s payment read the balances after '+rival+'’s was saved. One moment earlier and money goes wrong.' }
  if (stale.j && stale.s) return { title:rival+'’s payment is gone.', reason:name+'’s payment read both balances before '+rival+'’s was saved. It saved last and wrote over them. '+rival+' still has a receipt.' }
  const off = total - 2 * OPENING
  return { title:off < 0 ? dollars(-off)+' is missing.' : dollars(off)+' from nowhere.',
    reason:name+'’s payment read Jo’s balance before '+rival+'’s was saved, and Sam’s after. '
      +(off < 0 ? 'So the '+dollars(-off)+' left Sam and never reached Jo.' : 'So Sam got '+dollars(off)+' that never left Jo.') }
}
