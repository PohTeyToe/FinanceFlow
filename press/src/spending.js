import { spending } from '../engine/target/machine.js'
import { decode, encode, OPENING } from './tape.js'

export function readSpending(code = '', recipients = '') {
  const tape = decode(code)
  if (!tape || !/^[SC]+$/.test(recipients) || tape.length !== recipients.length) {
    return readSpending('A40000,B6000,B6000','SCC')
  }
  return tape.map((request,i) => ({ ...request, to:recipients[i] === 'S' ? 'Savings' : 'Cafe' }))
}

export function trackSpending(tape) {
  const code = encode(tape)
  const recipients = tape.map(r => r.to === 'Savings' ? 'S' : 'C').join('')
  const lines = spending(OPENING, code, recipients).split(';')
  const events = tape.map((request,i) => {
    const [status,ref,wallet,till,rows,savings] = lines[i].split(',')
    return { ...request, status, ref:+ref, wallet:+wallet, till:+till, rows:+rows, savings:+savings }
  })
  // Checking and Savings belong to the same caller. Only the Cafe is outside.
  const {wallet,savings,till} = events.at(-1)
  return { events, wallet, savings, spent:till, path:'spending/'+code+'/'+recipients }
}
