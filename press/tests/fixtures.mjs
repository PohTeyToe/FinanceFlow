import { settle } from '../engine/target/machine.js'
import source from '../engine/target/source.json' with { type: 'json' }
import { junit } from '../src/export.js'
import { puzzle, decode, run, day } from '../src/tape.js'
import { compare, readRetry } from '../src/retry.js'
import { readSpending, trackSpending } from '../src/spending.js'
import { readWallets, twoWallets } from '../src/wallets.js'
import { checkReceipt, readReceipts } from '../src/receipts.js'
import { compareOperations, readComparison } from '../src/compare.js'
import { closeAccount, readClosed } from '../src/closed.js'
import { readPages, readStatement } from '../src/pages.js'
import { cacheRuns } from './cache-fixtures.mjs'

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
const wallets = [
  'A6000,12000,1', '_6000,12000,1', 'A6000,12000,3', 'A50000,50000,0',
  'A1,50001,1', 'A101,100,2', '_1,3,0', 'A3999,4000,2'
].map(code => twoWallets(readWallets(code)))
const receipts = [
  '6000,40000,A,10000', '6000,40000,A,44000', '6000,40000,B,4000',
  '1,49999,A,1', '6000,44001,A,44000', '6000,44001,B,1', '99999,1,A,1'
].map(code => checkReceipt(readReceipts(code)))
const comparisons = ['A20000,3', '_20000,3', 'A50000,2', 'A99999,5', '_1,1']
  .flatMap(code => compareOperations(readComparison(code)))
const closings = [
  'A6000,6000,2', 'A6000,6000,1', 'A6000,6000,0', 'B6000,6000,2', 'B6000,6000,0',
  '_6000,3000,2', 'A50001,1,2', 'A6000,5999,2', 'B25000,25000,1', 'A1,2,2'
].map(code => closeAccount(readClosed(code)))
const pages = [
  '_6000,1,3', 'A6000,1,3', 'B6000,1,3', '_6000,0,3', '_6000,2,3', '_6000,1,2', '_6000,1,4',
  'B20000,1,2', 'B30000,1,3', '_40500,1,2', '_40501,1,3', 'A1,0,4', '_99999,2,2'
].map(code => readStatement(readPages(code)))
process.stdout.write(junit([
  ...tapes.map(tape => run(settle, tape)), ...edits, ...statements, ...wallets, ...receipts, ...comparisons, ...closings, ...pages, ...cacheRuns
], source.revision))
