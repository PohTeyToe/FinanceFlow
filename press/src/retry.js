import { compareRetry } from '../engine/target/machine.js'
import { DEFAULT, OPENING, readEvents } from './tape.js'

export function original(amount = DEFAULT.amount) {
  return { amount, key:'A', from:'Checking', to:'Cafe', note:'Lunch' }
}

export function retryPath(first, retry) {
  return 'retry/'+[first.amount, retry.key+retry.amount, retry.from, retry.to, retry.note].join('-')
}

export function readRetry(code = '') {
  const parts = /^([1-9]\d{0,4})-([AB])([1-9]\d{0,4})-(Checking|Savings)-(Cafe|Market)-(Lunch|Dinner)$/.exec(code)
  if (!parts || +parts[1] > OPENING) return [original(), { ...original(), note:'Dinner' }]
  const [,first,key,amount,from,to,note] = parts
  return [original(+first), { amount:+amount, key, from, to, note }]
}

export function compare(first, retry) {
  const response = compareRetry(OPENING, first.amount, retry.amount, retry.key,
    retry.from==='Savings', retry.to==='Market', retry.note==='Dinner')
  const events = readEvents(response, [first,retry])
  const last = events[1]
  return { events, total:last.till+last.market, path:retryPath(first,retry) }
}
