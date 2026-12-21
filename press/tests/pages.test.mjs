import test from 'node:test'
import assert from 'node:assert/strict'
import { explain, headline, readPages, readStatement } from '../src/pages.js'
import { OPENING } from '../src/tape.js'

const refs = page => page.rows.map(row => row.ref)

test('a retry between the pages repeats a row and hides the second payment', () => {
  const settings = readPages()
  const run = readStatement(settings)
  assert.deepEqual(run.events.map(e => [e.note, e.status, e.ref, e.wallet]), [
    ['Bakery','paid',1,48800], ['Bus pass','paid',2,46300], ['Books','paid',3,42300], ['Flowers','paid',4,40500],
    ['Cafe','paid',5,34500], ['Cafe','paid',6,28500]
  ])
  assert.deepEqual(run.pages.map(refs), [[5,4,3],[3,2,1]])
  assert.deepEqual(run.pages.map(page => page.total), [5,6])
  assert.deepEqual(run.pages[1].again, [3])
  assert.deepEqual(run.missed.map(row => row.ref), [6])
  assert.equal(run.paid, 2)
  assert.equal(run.seen, 1)
  assert.equal(run.path, 'pages/_6000,1,3')
  assert.equal(headline(run), 'Jo paid the Cafe twice.')
  assert.match(explain(run, settings), /Page 2 repeats Books \$40 and neither page shows the second Cafe payment\. The pages show the Cafe once\./)
})

test('key A returns the receipt, so page 2 continues where page 1 ended', () => {
  for (const after of [0,1,2]) {
    const run = readStatement({ ...readPages(), key:'A', after })
    assert.equal(run.retry.status, 'repeat')
    assert.equal(run.retry.ref, 5)
    assert.deepEqual(run.pages.map(refs), [[5,4,3],[2,1]])
    assert.deepEqual(run.missed, [])
    assert.equal(run.seen, run.paid)
    assert.equal(headline(run), 'Jo paid the Cafe once.')
  }
})

test('the retry position decides whether the pages match the ledger', () => {
  const before = readStatement({ ...readPages(), after:0 })
  assert.deepEqual(before.pages.map(refs), [[6,5,4],[3,2,1]])
  assert.equal(before.seen, 2)
  assert.match(explain(before, { after:0 }), /pages match the ledger/)
  const later = readStatement({ ...readPages(), key:'B', after:2 })
  assert.deepEqual(later.pages.map(refs), [[5,4,3],[2,1]])
  assert.deepEqual(later.missed.map(row => row.ref), [6])
  assert.match(explain(later, { after:2 }), /Neither page shows it until Jo reloads page 1/)
})

test('the last rows of page 1 come back for every page size', () => {
  for (const [size, first, second] of [[2,[5,4],[4,3]], [3,[5,4,3],[3,2,1]], [4,[5,4,3,2],[2,1]]]) {
    const run = readStatement({ ...readPages(), size })
    assert.deepEqual(run.pages.map(refs), [first, second])
    assert.deepEqual(run.pages[1].again, [first.at(-1)])
    // Older rows past page 2 are not missing. Only the new payment is.
    assert.deepEqual(run.missed.map(row => row.ref), [6])
  }
})

test('failed payments add no rows', () => {
  const short = readStatement(readPages('_40501,1,3'))
  assert.equal(short.first.status, 'short')
  assert.equal(short.retry.status, 'short')
  assert.deepEqual(short.pages.map(refs), [[4,3,2],[1]])
  assert.equal(headline(short), 'Jo paid the Cafe nothing.')
  assert.match(explain(short, { after:1 }), /nothing reaches the Cafe/)
  const second = readStatement(readPages('B30000,1,3'))
  assert.deepEqual([second.first.status, second.retry.status], ['paid','short'])
  assert.deepEqual(second.pages.map(refs), [[5,4,3],[2,1]])
  assert.match(explain(second, { after:1 }), /low funds/)
})

test('every edit keeps money in Checking or the Cafe and round-trips its link', () => {
  for (const key of ['A','B','_']) for (const after of [0,1,2]) for (const size of [2,3,4]) {
    for (const amount of [1,6000,20250,40500,40501,99999]) {
      const settings = { key, amount, after, size }
      const run = readStatement(settings)
      assert.deepEqual(readPages(run.path.split('/')[1]), settings)
      for (const e of run.events) assert.equal(e.wallet + e.till, OPENING)
      assert.equal(run.steps.length, 4)
      for (const page of run.pages) assert.ok(page.rows.length <= size)
      assert.ok(run.seen <= run.paid)
      assert.ok(explain(run, settings))
    }
  }
})

test('invalid links fall back to the statement example', () => {
  for (const code of ['C1,1,3','A0,1,3','A1,3,3','A1,1,5','A1,1,1','A100000,1,3','A1,1,3x','']) {
    assert.deepEqual(readPages(code), readPages())
  }
  assert.throws(() => readStatement({ ...readPages(), size:5 }))
  assert.throws(() => readStatement({ ...readPages(), key:'C' }))
  assert.throws(() => readStatement({ ...readPages(), after:-1 }))
})
