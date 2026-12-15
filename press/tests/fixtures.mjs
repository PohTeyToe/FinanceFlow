import { settle } from '../engine/target/machine.js'
import source from '../engine/target/source.json' with { type: 'json' }
import { junit } from '../src/export.js'
import { puzzle, decode, run, day } from '../src/tape.js'
import { compare, readRetry } from '../src/retry.js'
import { readSpending, trackSpending } from '../src/spending.js'

const today = puzzle(settle, day())
const tapes = [
  'A6000,A6000,A6000,A6000,A6000,A6000',
  '_6000,_6000,_6000,_6000,_6000,_6000',
  'A1,_49999,A1,A2,_1',
  'A50001,A35000,A35000,B15000,C1',
  'A1111,A2222,B1111,_1111,B1111',
  'A99999,B1,C1,B1,C1,A1',
].map(decode)
tapes.push(today.initial, today.answer)
const edits = [
  '6000-A6000-Checking-Cafe-Dinner',
  '6000-A6001-Checking-Cafe-Lunch',
  '6000-A6000-Savings-Cafe-Lunch',
  '6000-A6000-Checking-Market-Lunch',
  '6000-B6001-Savings-Market-Dinner',
  '50000-B1-Checking-Cafe-Dinner',
  '50000-A50000-Checking-Cafe-Lunch'
].map(code => compare(...readRetry(code)))
const statements = [
  readSpending(),
  readSpending('A40000,B6000,B6000','CCC'),
  readSpending('A1,A1,A1,_49999,B1','SSCSS'),
  readSpending('A50001,A12345,A12345,A12345,_1','SCCSC')
].map(trackSpending)
process.stdout.write(junit([...tapes.map(tape => run(settle, tape)), ...edits, ...statements], source.revision))
