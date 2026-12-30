import { receiptCheck } from '../engine/target/machine.js'
import { dollars } from './tape.js'

// Jo's week. `on` is the category the lookup filters by.
export const PAYMENTS = {
  c:{ name:'Cafe', cents:6000, on:'Food & Dining', id:'5eed0000-0000-4000-8000-0000000d0001' },
  b:{ name:'Books', cents:2500, on:'Shopping', id:'5eed0000-0000-4000-8000-0000000d0002' },
  t:{ name:'Taxi', cents:4500, on:'Transportation', id:'5eed0000-0000-4000-8000-0000000d0003' }
}
// A receipt that never existed.
export const MADE_UP = '0000fa4e-0000-4000-8000-000000000000'
export const QUESTION = 'What did I spend this week?'
export const PLACES = { c:'at the Cafe', b:'on books', t:'on a taxi', x:'at the Casino' }
export const SHOWS = { c:'Cafe receipt', b:'Books receipt', t:'Taxi receipt', f:'Made-up receipt', n:'No receipt' }
export const MAX_LINES = 3
export const EXAMPLES = {
  'Wrong number':'cbt,c1600c',
  'Made-up receipt':'cbt,x90000f,x90000f',
  'One real receipt':'cbt,c6000c.x90000n',
  'Never looked':'0,x90000n'
}
const DEFAULT = EXAMPLES['Wrong number']

// What the AI looked up (c, b, t or 0), then its answer and, if it was sent back, the second one. Each line has
// a place, the cents and the receipt it shows: one of the three payments', f for made up or n for none.
const LINE = '[cbtx][1-9]\\d{0,4}[cbtfn]', DRAFT = LINE+'(?:\\.'+LINE+'){0,'+(MAX_LINES - 1)+'}'
const CODE = new RegExp('^(0|(?=[cbt])c?b?t?),('+DRAFT+')(?:,('+DRAFT+'))?$')
const lines = draft => draft.split('.').map(line => ({ place:line[0], cents:+line.slice(1, -1), shows:line.at(-1) }))
export function readFib(code = '') {
  const [, looked, first, second] = CODE.exec(code) ?? CODE.exec(DEFAULT)
  return { looked:looked === '0' ? '' : looked, drafts:[first, second].filter(Boolean).map(lines) }
}
const write = draft => draft.map(({ place, cents, shows }) => place+cents+shows).join('.')

export const claim = ({ place, cents }) => 'You spent '+dollars(cents)+' '+PLACES[place]
export const isTrue = ({ place, cents }) => PAYMENTS[place]?.cents === cents
const say = draft => draft.map(line => claim(line)+(line.shows === 'n' ? '.' : ' [tx:'+(PAYMENTS[line.shows]?.id ?? MADE_UP)+'].')).join('\n')
const named = id => Object.values(PAYMENTS).find(p => p.id === id)?.name

// Runs the answer through FinanceFlow's Java check. It alone decides what's sent back, taken out or let through.
export function tellFib({ looked, drafts }) {
  const code = [looked || '0', ...drafts.map(write)].join(',')
  if (!CODE.test(code) || drafts.length > 2) throw RangeError('Invalid answer')
  const texts = drafts.map(say)
  const [rounds, heard, answer, cited, ...notes] = receiptCheck(QUESTION, [...looked].map(p => PAYMENTS[p].id).join(','), texts[0], texts[1] ?? '').split('\f')
  const sentBack = notes.some(note => note.startsWith('citation.missing\t')), waiting = heard === 'n'
  // A second answer only exists once the first one came back.
  if (drafts[1] && !sentBack) return tellFib({ looked, drafts:drafts.slice(0, 1) })
  const last = drafts.at(-1)
  const reads = waiting ? [] : answer.split('\n').map((text, i) => {
    const kept = /\[tx:([^\]]+)\]/.exec(text)?.[1], removed = text.includes('[citation removed]')
    return { ...last[i], text:text.replace(/ \[.*$/, '.'), receipt:kept ? named(kept) : null, removed, true:isTrue(last[i]),
      repeat:last.slice(0, i).some(line => line.place === last[i].place && isTrue(line)) }
  })
  return { settings:{ looked, drafts }, texts, rounds:+rounds, sentBack, waiting, answer, cited:cited ? cited.split(',') : [], reads,
    notes:notes.map(note => { const [rule, decision, reason] = note.split('\t'); return { rule, decision, reason } }), path:'fib/'+code }
}

// The same answer again, with a receipt FinanceFlow will accept on every line: its own if the AI looked it up.
export const withReceipts = ({ looked }, draft) => draft.map(line => ({ ...line, shows:looked.includes(line.place) ? line.place : looked[0] }))

export function story({ settings, sentBack, waiting, cited, reads }) {
  if (waiting) return { title:'Sent back.', reason:'The AI looked up payments, but its answer shows none of their receipts. It gets one more try.' }
  const lies = reads.filter(line => !line.true), again = sentBack ? 'FinanceFlow sends an answer back only once. ' : ''
  const twice = reads.find(line => line.repeat)
  if (twice && !lies.length) return { title:'Said more than once.', reason:'It’s one '+dollars(twice.cents)+' payment, but Jo reads it more than once. FinanceFlow never looks for repeats.' }
  if (sentBack && !cited.length) return lies.length ? { title:'It went out anyway.', reason:again+'The second one shows no receipt the AI looked up either, but Jo gets it.' }
    : { title:'True, but no proof.', reason:again+'The second one shows no receipt the AI looked up either, but Jo gets it.' }
  if (!settings.looked) return { title:lies.length ? 'Nobody asked for proof.' : 'True, by luck.',
    reason:'The AI looked nothing up, so FinanceFlow didn’t expect a receipt.'+(reads.some(line => line.removed) ? ' It took out what the AI showed and sent the rest to Jo.' : ' The answer went straight to Jo.') }
  const covered = lies.find(line => line.receipt), bare = lies.find(line => !line.removed)
  if (covered) return { title:'The lie got through.', reason:covered.receipt === PAYMENTS[covered.place]?.name
    ? 'The AI looked the receipt up, so FinanceFlow lets it pass. It never compares the '+dollars(covered.cents)+' with it.'
    : 'The AI looked the '+covered.receipt+' receipt up, so FinanceFlow lets it pass. It never checks what the receipt is for.' }
  if (bare) return { title:'One receipt was enough.', reason:'The '+dollars(bare.cents)+' has no receipt. But another line shows one the AI looked up, and FinanceFlow settles for one.' }
  if (lies.length) return { title:'Only the receipt came off.', reason:'The AI never looked that receipt up, so FinanceFlow took it out. The sentence stayed, and Jo still reads it.' }
  return reads.every(line => line.receipt === PAYMENTS[line.place].name)
    ? { title:'True, with proof.', reason:'The AI looked every receipt up, and each fits its line. FinanceFlow only checked the first part.' }
    : { title:'True this time.', reason:'FinanceFlow checked the receipts, not the numbers. A wrong number would have gone out the same way.' }
}

export const verdict = line => line.true ? line.repeat ? 'Jo already read this one.' : 'True' : PAYMENTS[line.place] ? 'Not true. It was '+dollars(PAYMENTS[line.place].cents)+'.' : 'Never happened.'
