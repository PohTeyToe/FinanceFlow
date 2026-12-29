import { cross } from '../engine/target/machine.js'
import { OPENING, dollars } from './tape.js'

export const EXAMPLES = { 'Taking turns':'t6000.4000,jsjjss', 'Stuck':'o6000.4000,jsjs', 'No locks':'n6000.4000,jsjsjs' }
export const STEPS = 3
const names = { j:'Jo', s:'Sam' }

// t, o or n: today's order, the payer's own account first, or no locks. Then Jo's amount, Sam's amount and
// one letter per step: whose payment moves.
export function readLocks(code = '') {
  const match = /^([ton])([1-9]\d{0,4})\.([1-9]\d{0,4})(?:,([js]{1,8}))?$/.exec(code)
  if (!match || +match[2] > OPENING || +match[3] > OPENING) return readLocks(EXAMPLES['Taking turns'])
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

// What everyone has after each step. The first moment is before anybody moved.
export function crossing({ order, jo, sam, tape }) {
  if (!/^[ton]$/.test(order) || !/^[js]{0,8}$/.test(tape)) throw RangeError('Invalid steps')
  if ([jo, sam].some(cents => !Number.isInteger(cents) || cents < 1 || cents > OPENING)) throw RangeError('Invalid amount')
  const text = cross(OPENING, jo, sam, order, tape)
  const moments = [start, ...(text ? text.split(';') : []).map(line => {
    const [who, event, joSaved, joHolder, samSaved, samHolder, ...rest] = line.split(',')
    return { who, event, saved:{ j:+joSaved, s:+samSaved }, holder:{ j:joHolder || null, s:samHolder || null },
      j:payment(...rest.slice(0, 5)), s:payment(...rest.slice(5)) }
  })]
  const steps = moments.slice(1).map(m => m.who).join(''), end = moments.at(-1)
  const finished = !!(end.j.ref && end.s.ref), stuck = moments.some(m => m.event === 'c')
  const right = { j:OPENING - jo + sam, s:OPENING + jo - sam }
  return { settings:{ order, jo, sam, tape:steps }, moments, end, finished, stuck,
    wrong:finished && (end.saved.j !== right.j || end.saved.s !== right.s),
    path:'locks/'+order+jo+'.'+sam+(steps && ','+steps) }
}

export const canMove = (moment, who) => !moment[who].ref && !moment[who].waits

// Every order the steps can go in. An order that gets stuck ends there, because someone has to pay again.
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
  if (m.event === 'c') return { title:'They got stuck.', reason:'Each payment held the account the other one needed. After a second the database noticed and cancelled '+name+'’s, so '+name+' gets an error. Nothing was paid.' }
  if (m.event === 'w') return { title:name+'’s payment waits.', reason:rival+'’s payment has '+names[m[who].waits]+'’s account locked until it saves.' }
  if (m.event === 'p') return { title:name+' paid.', reason:order === 'n' ? 'It wrote both balances. '+rival+'’s payment '+(m[other].done ? 'still goes by what it read before.' : 'hasn’t read anything yet.')
    : m[other].done ? 'Saving opened both locks, so '+rival+'’s payment goes on.' : 'Saving opened both locks. '+rival+'’s payment is next.' }
  const both = m[who].done === 2, account = names[order === 'o' ? who : 'j']
  if (order === 'n') return both ? { title:name+'’s payment read both.', reason:'Next it writes down what they should be, whatever happens in between.' }
    : { title:name+'’s payment read '+dollars(m[who].read.j)+'.', reason:'That’s Jo’s balance right now. Nothing stops '+rival+'’s payment from changing it.' }
  return both ? { title:name+'’s payment has both.', reason:'Now it can move the money. Nobody else can change either account.' }
    : { title:name+'’s payment has '+account+'’s account.', reason:'It needs '+names[account === 'Jo' ? 's' : 'j']+'’s too before it can move any money.' }
}

// Both payments went through. `last` saved last, and without locks that's whose numbers stand.
function ending({ settings, stuck, moments }, m, last, first, amounts) {
  const name = names[last], rival = names[first], total = m.saved.j + m.saved.s
  if (settings.order !== 'n') {
    if (stuck) return { title:'Both paid in the end.', reason:'The database cancelled one payment, and somebody had to pay again.' }
    if (settings.order === 'o') return { title:'Both paid. Lucky.', reason:'One payment got both accounts before the other took its first. Real payments don’t get to pick.' }
    return { title:'Both paid.', reason:moments.some(moment => moment.event === 'w') ? 'Whoever locks Jo’s account first also gets Sam’s. The other one waits its turn.' : 'One was done before the other one started.' }
  }
  // Which of the two accounts it read before the first payment was saved.
  const stale = { j:m[last].read.j === OPENING, s:m[last].read.s === OPENING }
  if (!stale.j && !stale.s) return { title:'Both paid. Lucky.', reason:name+'’s payment read the balances after '+rival+'’s was saved. One moment earlier and money goes wrong.' }
  if (stale.j && stale.s) return { title:rival+'’s '+amounts[first]+' payment is gone.', reason:name+'’s payment read both balances before '+rival+'’s was saved. It saved last and wrote over them. '+rival+' still has a receipt.' }
  const off = total - 2 * OPENING
  return { title:off < 0 ? dollars(-off)+' is missing.' : dollars(off)+' came out of nowhere.',
    reason:name+'’s payment read Jo’s balance before '+rival+'’s was saved, and Sam’s after. '
      +(off < 0 ? 'So the '+dollars(-off)+' left Sam and never reached Jo.' : 'So Sam got '+dollars(off)+' that never left Jo.') }
}
