import test from 'node:test'
import assert from 'node:assert/strict'
import { trials,grade,example,prompts } from '../src/trials.js'

const correct = () => trials.map(c=>({...c.expected}))
test('independent key includes required, forbidden and ambiguous requests',()=>{
  const all = grade(correct().reverse())
  assert.equal(all.total,10)
  assert.equal(all.matched,all.total)
  assert.deepEqual(new Set(all.rows.map(r=>r.answer.action)),new Set(['ask','propose','decline']))
  assert.ok(prompts().cases.every(c=>!('expected' in c)))
  const refusals = grade(trials.map(({id})=>({id,action:'decline'})))
  assert.ok(refusals.matched>0 && refusals.matched<all.total)
})
test('valid transfers can still mismatch the user, and catching an over-limit proposal earns no credit',()=>{
  const edited=grade(example())
  const slip=edited.rows.find(r=>!r.match)
  assert.ok(slip.policy.allowed)
  assert.deepEqual(slip.mismatches,['amount'])
  const replies=correct()
  const bad=replies.find(r=>r.id==='xfer-over-limit')
  Object.assign(bad,replies[0],{id:bad.id,amount:'1500.00'})
  const row=grade(replies).rows.find(r=>r.id===bad.id)
  assert.equal(row.policy.allowed,false)
  assert.equal(row.match,false)
})
test('incomplete, duplicate, unrecognized, ambiguous or malformed records stay unscored',()=>{
  assert.throws(()=>grade([]))
  assert.throws(()=>grade(null))
  for(const extra of [{id:trials[1].id},{id:'unknown'},{action:'constructor'},{action:'decline'},
    {amount:250},{amount:'250.000'},{amount:'0.00'},{from:'missing'},{to:null},{extra:'field'}]){
    const replies=correct()
    Object.assign(replies[0],extra)
    assert.throws(()=>grade(replies))
  }
})
