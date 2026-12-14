import test from 'node:test'
import assert from 'node:assert/strict'
import { examples, draft, verdict, experiment } from '../src/approval.js'

test('all Java decisions and reasons match the recordings',()=>{
  for (const example of examples) assert.deepEqual(verdict(draft(example)).decisions,example.recorded)
})

test('a memo cannot pay, a named recipient still needs a human, and retries return the same receipt',()=>{
  const input = draft(examples[0])
  const lab = experiment(input)
  assert.equal(lab.confirm().last.status,'blocked')
  assert.equal(lab.retry().last.till,0)
  input.message += ' '+input.to.accountNumber
  assert.equal(lab.update(input).last.status,'hold')
  assert.equal(lab.retry().last.till,0)
  assert.equal(lab.reject().last.status,'declined')
  assert.equal(lab.confirm().last.till,0)
  lab.update(input)
  const paid = lab.confirm().last
  assert.equal(paid.till,90000)
  assert.equal(paid.rows,2)
  assert.deepEqual(lab.retry().last,{...paid,status:'repeat'})
  input.amount = '1000.01'
  assert.equal(lab.update(input).last.status,'blocked')
  assert.equal(lab.retry().last.till,0)
})
