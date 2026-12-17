import { settle } from '../engine/target/machine.js'
import { run } from './tape.js'

export function readReceipts(code = '') {
  const parts = /^([1-9]\d{0,4}),([1-9]\d{0,4}),([AB]),([1-9]\d{0,4})$/.exec(code)
  if (!parts) return { A:6000, B:40000, retry:'A', C:10000 }
  return { A:+parts[1], B:+parts[2], retry:parts[3], C:+parts[4] }
}

export function checkReceipt(settings) {
  const { A, B, retry, C } = settings
  if (retry !== 'A' && retry !== 'B') throw RangeError('Choose payment A or B')
  const tape = ['A','B',retry,'C'].map(key => ({ key, amount:settings[key] }))
  return { ...run(settle,tape), path:'receipts/'+[A,B,retry,C].join(',') }
}
