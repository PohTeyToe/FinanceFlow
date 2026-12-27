// All amounts cross the JS/Java boundary as integer cents. Keys are local to a run.
export const OPENING = 50000
export const MAX_TRIES = 10
export const DEFAULT = { amount: 6000, count: 6, reuse: true }
// A refusal under a key is final. "refused" is the bank repeating the first one.
export const labels = { paid: 'Paid', repeat: 'Copy', conflict: 'Conflict', short: 'Low funds', refused: 'Still no',
  blocked: 'Blocked', hold: 'Review', declined: 'Declined' }

export function dollars(cents) {
  const n = cents / 100
  return '$' + (Number.isInteger(n) ? n : n.toFixed(2))
}

export function parseAmount(text) {
  const value = text.trim()
  if (!/^(?:\d{1,4}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return null
  const [whole, cents = ''] = value.split('.')
  const amount = Number(whole) * 100 + Number(cents.padEnd(2, '0'))
  return amount >= 1 && amount <= 99999 ? amount : null
}

export function burst({ amount, count, reuse }) {
  return Array.from({ length: count }, () => ({ amount, key: reuse ? 'A' : '_' }))
}

export function encode(tape) {
  if (!tape.length || tape.length > MAX_TRIES || tape.some(({ amount, key }) =>
    !Number.isInteger(amount) || amount < 1 || amount > 99999 || !/^[ABC_]$/.test(key))) {
    throw new RangeError('Invalid transfer tape')
  }
  // Only Timed out asks about a payment. No link can.
  return tape.map(({ amount, key, asks }) => (asks ? '?' : '') + key + amount).join(',')
}

export function decode(text) {
  if (!/^[ABC_][1-9]\d{0,4}(,[ABC_][1-9]\d{0,4}){0,9}$/.test(text)) return null
  return text.split(',').map(entry => ({ amount: Number(entry.slice(1)), key: entry[0] }))
}

export function settleEvents(settle, tape) {
  return readEvents(settle(OPENING, encode(tape)), tape)
}

// A successful response carries a historical balance, independent of the live accounts.
export function readEvents(response, tape) {
  const lines = response.split(';')
  if (lines.length !== tape.length) throw Error('Missing response')
  return lines.map((line, index) => {
    const [status, ref, wallet, till, rows, balance, savings, market, note] = line.split(',')
    const event = { ...tape[index], status, ref:+ref, wallet:+wallet, till:+till, rows:+rows,
      receiptBalance:balance === '' ? null : +balance }
    if (savings !== undefined) event.savings = +savings
    if (market !== undefined) Object.assign(event, { market:+market, receiptNote:note || null })
    return event
  })
}

export function run(settle, tape) {
  const events = settleEvents(settle, tape)
  const count = status => events.filter(event => event.status === status).length
  return {
    events, paid: count('paid'), copies: count('repeat'), conflicts: count('conflict'),
    short: count('short'), total: events.at(-1).till, balance: events.at(-1).wallet
  }
}

export function day(offset = 0, anchor = new Date()) {
  return new Date(+anchor + offset * 86400000).toISOString().slice(0, 10)
}

// The answer is a legal assignment fed to the very same Java engine as the guesses.
// Each pair of repeated amounts can be a second payment, a copy or a conflict.
export function puzzle(settle, date) {
  let seed = Number(date.replaceAll('-', ''))
  function pick(n) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return Math.floor(seed / 4294967296 * n)
  }
  const a = 5 + pick(15), b = 21 + pick(11), c = 33 + pick(17)
  const entries = [[a, 'A'], [b, 'B'], [c, 'C'], [a, 'A'], [b, 'B'], [c, 'C']]
  // Shuffle a solvable challenge. Keep one deliberate copy and one conflict.
  for (let i = entries.length - 1; i > 0; i--) {
    const j = pick(i + 1)
    ;[entries[i], entries[j]] = [entries[j], entries[i]]
  }
  // Only introduce collisions after these keys already have a receipt.
  entries.splice(1 + pick(entries.length), 0, [50 + pick(15), entries[0][1]])
  if (pick(2)) {
    const last = entries.at(-1)
    last[1] = entries.find(([n]) => n !== last[0] && n < 50)[1]
  }
  const remap = new Map()
  const answer = entries.map(([amount, letter]) => {
    if (!remap.has(letter)) remap.set(letter, 'ABC'[remap.size])
    return { amount: amount * 100, key: remap.get(letter) }
  })
  const { total, copies } = run(settle, answer)
  return { date, total, copies, answer, initial: answer.map(item => ({ ...item, key: 'A' })) }
}

export function solved(goal, result) {
  return result.total === goal.total && result.copies === goal.copies
}

// Share the objective, never the answer. Only the first use of a letter matters,
// so we can try A, then AB, then ABC instead of permuting the letter names.
export function challenge(settle, code) {
  if (!/^[1-9]\d{0,4}(,[1-9]\d{0,4}){1,6}-\d{1,5}-[0-6]$/.test(code)) return null
  const [amounts, total, copies] = code.split('-')
  const initial = amounts.split(',').map(amount => ({ amount: +amount, key: 'A' }))
  const goal = { initial, code, total: +total, copies: +copies }
  if (solved(goal, run(settle, initial))) return null
  const answer = initial.map(entry => ({ ...entry }))
  function find(i, used) {
    if (i === answer.length) return solved(goal, run(settle, answer))
    for (let k = 0; k < Math.min(used+1, 3); k++) {
      answer[i].key = 'ABC'[k]
      if (find(i+1, Math.max(used,k+1))) return true
    }
    return false
  }
  return find(1, 1) ? { ...goal, answer } : null
}
