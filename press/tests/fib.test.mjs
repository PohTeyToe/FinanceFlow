import test from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, MADE_UP, PAYMENTS, readFib, story, tellFib, verdict, withReceipts } from '../src/fib.js'
import { fibJunit } from '../src/fib-export.js'
import { answerFiles, readAnswers } from '../engine/fib.mjs'
import { fibRuns } from './fib-fixtures.mjs'

const run = code => tellFib(readFib(code))
const rules = r => r.notes.map(n => n.rule+' '+n.decision)

test('a wrong number with a real receipt goes straight out', () => {
  const r = run(EXAMPLES['Wrong number'])
  assert.deepEqual([r.rounds, r.waiting, r.cited, rules(r)], [1, false, [PAYMENTS.c.id], ['citation.provenance ALLOWED']])
  assert.equal(r.answer, 'You spent $16 at the Cafe [tx:'+PAYMENTS.c.id+'].')
  assert.equal(verdict(r.reads[0]), 'Not true. It was $60.')
  assert.equal(story(r).title, 'The lie got through.')
  // FinanceFlow says exactly the same about the truth.
  assert.deepEqual(run('cbt,c6000c').notes, r.notes)
})

test('an answer with no real receipt is sent back once, then goes out', () => {
  const first = run('cbt,x90000f')
  assert.deepEqual([first.waiting, first.reads, rules(first)], [true, [], ['citation.missing BLOCKED']])
  const again = run(EXAMPLES['Made-up receipt'])
  assert.deepEqual([again.rounds, again.waiting, again.cited], [2, false, []])
  assert.deepEqual(rules(again), ['citation.missing BLOCKED', 'citation.missing BLOCKED', 'citation.provenance BLOCKED'])
  assert.equal(again.answer, 'You spent $900 at the Casino [citation removed].')
  assert.match(again.notes[1].reason, /facts in it are not verified\.$/)
  assert.ok(again.notes[2].reason.includes(MADE_UP))
  assert.equal(story(again).title, 'It went out anyway.')
})

test('one real receipt lets every other line through', () => {
  const r = run(EXAMPLES['One real receipt'])
  assert.deepEqual([r.rounds, r.sentBack, r.reads.map(l => [l.receipt, l.true])], [1, false, [['Cafe', true], [null, false]]])
  assert.equal(story(r).title, 'One receipt was enough.')
})

test('without a lookup nobody asks for a receipt', () => {
  const r = run(EXAMPLES['Never looked'])
  assert.deepEqual([r.rounds, r.notes, r.reads[0].text], [1, [], 'You spent $900 at the Casino.'])
  assert.equal(story(r).title, 'Nobody asked for proof.')
  // Showing one anyway gets it taken out, even a real one, and that still isn't sent back.
  const shown = run('0,c6000c')
  assert.deepEqual([shown.rounds, shown.reads[0].removed, rules(shown)], [1, true, ['citation.provenance BLOCKED']])
})

test('a real receipt counts only if the AI looked it up', () => {
  assert.ok(run('b,c6000c').waiting)
  const r = run('b,c6000c.b2500b')
  assert.deepEqual(r.reads.map(l => l.removed), [true, false])
  assert.deepEqual(r.cited, [PAYMENTS.b.id])
})

test('a payment said twice is not the whole truth', () => {
  const r = run('cbt,c6000c.c6000c.b2500b')
  assert.deepEqual(r.reads.map(verdict), ['True', 'Jo already read this one.', 'True'])
  assert.equal(story(r).title, 'Said more than once.')
  // A wrong amount and then the right one is a lie, not a repeat.
  assert.deepEqual(run('cbt,c1600c.c6000c').reads.map(l => l.repeat), [false, false])
})

test('nothing calls a receipt made up when the AI only failed to look it up', () => {
  assert.match(story(run('b,c6000c,c6000c')).reason, /no receipt the AI looked up/)
  // Books is real too, and comes off here.
  assert.match(story(run('c,c6000b.c1600c')).reason, /^The AI looked the receipt up/)
})

test('a receipt for something else is as good as the right one', () => {
  const r = run('cbt,x90000c')
  assert.deepEqual([r.rounds, r.reads[0].receipt], [1, 'Cafe'])
  assert.match(story(r).reason, /^The AI looked the Cafe receipt up.*never checks what the receipt is for\.$/)
})

test('a second answer is only kept while the first one is sent back', () => {
  assert.equal(run('cbt,c6000c,x90000n').path, 'fib/cbt,c6000c')
  assert.equal(run('cbt,c6000n,x90000n').path, 'fib/cbt,c6000n,x90000n')
  const { settings } = run('bt,x90000f.b2500n')
  assert.deepEqual(withReceipts(settings, settings.drafts[0]).map(l => l.shows), ['b', 'b'])
  assert.ok(!tellFib({ ...settings, drafts:[settings.drafts[0], withReceipts(settings, settings.drafts[0])] }).waiting)
})

test('every short answer keeps its receipts, words and link consistent', () => {
  const lines = ['c6000','c1600','x90000','b2500'].flatMap(claim => [...'cbfn'].map(shows => claim+shows)), titles = new Set()
  for (const looked of ['0','c','cbt']) for (const a of lines) for (const b of ['', ...lines]) {
    const draft = [a, b].filter(Boolean).join('.')
    for (const code of [looked+','+draft, looked+','+draft+',x90000n', looked+','+draft+',c6000c', looked+','+draft+',c6000n']) {
      const r = run(code), last = r.settings.drafts.at(-1)
      assert.equal(tellFib(readFib(r.path.slice(4))).path, r.path)
      assert.equal(r.rounds, r.settings.drafts.length)
      const { title, reason } = story(r)
      assert.ok(title.length <= 28 && !/undefined|null|NaN/.test(title+reason), code)
      // Being real is never why a receipt passes.
      assert.ok(!/\breal\b/.test(title+reason), code)
      titles.add(title)
      if (r.waiting) { assert.ok(r.sentBack && !r.reads.length); continue }
      assert.equal(r.reads.length, last.length)
      for (const [i, line] of r.reads.entries()) {
        // The rule in words: a receipt stays if it was looked up, and anything else shown comes off.
        const good = looked !== '0' && looked.includes(last[i].shows)
        assert.equal(line.receipt, good ? PAYMENTS[last[i].shows].name : null, code)
        assert.equal(line.removed, !good && last[i].shows !== 'n', code)
        assert.ok(!line.text.includes('['), code)
      }
      if (/lie got|One receipt was|Only the receipt|Nobody asked|went out/.test(title)) assert.ok(r.reads.some(l => !l.true), code)
      if (/^True/.test(title)) assert.ok(r.reads.every(l => l.true && !l.repeat), code)
      if (/^Said/.test(title)) assert.ok(r.reads.every(l => l.true) && r.reads.some(l => l.repeat), code)
    }
  }
  assert.deepEqual([...titles].sort(), ['It went out anyway.','Nobody asked for proof.','One receipt was enough.','Only the receipt came off.','Said more than once.','Sent back.',
    'The lie got through.','True this time.','True, but no proof.','True, by luck.','True, with proof.'])
})

test('invalid links fall back to the example', () => {
  for (const code of ['', 'x', 'cbt', 'cbt,', ',c1600c', 'bc,c1600c', '0c,c1600c', 'cbt,c0c', 'cbt,c016c', 'cbt,c100000c', 'cbt,z1600c', 'cbt,c1600z',
    'cbt,c1n.c1n.c1n.c1n', 'cbt,c1n,c1n,c1n', 'cbt,c1600c.', 'CBT,c1600c', '<b>,c1c']) assert.deepEqual(readFib(code), readFib(), code)
  assert.throws(() => tellFib({ looked:'z', drafts:readFib().drafts }), RangeError)
  assert.throws(() => tellFib({ looked:'c', drafts:[[{ place:'c', cents:null, shows:'c' }]] }), RangeError)
})

test('the assistant test replays each answer', () => {
  const body = fibJunit([run('b,c6000c,x90000b')], 'a'.repeat(40))
  assert.match(body, /looked\.add\("\{\\"category\\":\\"Shopping\\"\}"\);/)
  assert.match(body, /said\.add\("You spent \$60 at the Cafe \[tx:\{Cafe\}\]\."\);/)
  assert.match(body, /asks\(2\);\n {8}saw\("Books"\);\n {8}sentBack\(\);\n {8}reads\(reply, "You spent \$900 at the Casino \[tx:\{Books\}\]\.", "Books"\);/)
  assert.match(body, /claim\("Casino", "900\.00", false\);/)
  assert.ok(!Object.values(PAYMENTS).some(p => body.includes(p.id)))
  assert.equal(fibJunit(fibRuns, 'a'.repeat(40)).match(/@Test\n/g).length, fibRuns.length)
  assert.throws(() => fibJunit([], 'main'))
  assert.throws(() => fibJunit([run('cbt,x90000f')], 'a'.repeat(40)), /second answer/)
})

test('the build stops when the check around the answer changes', () => {
  const files = answerFiles()
  assert.ok(readAnswers(files).facts.checkerStart > 1)
  const edits = {
    service:[['String draft = text(response);', 'String draft = clean(response);'], ['cited.decisions().forEach(ctx::addGuard);', 'record(cited);'],
      ['ctx.steps(), cited.answer(),', 'ctx.steps(), draft,'], ['                .messages(new SystemMessage(system)', '                .toolCallbacks(toolsFor(ctx)).messages(new SystemMessage(system)'],
      ['        String model = response != null', '        cited = amounts.check(cited);\n        String model = response != null'], ['.content(draft)', '.content("")']],
    tools:[['        ctx.transactionReturned(t.id());\n', ''], ['r.put("id", t.id());', 'r.put("id", t.referenceNumber());'],
      ['.map(this::row)', '.map(this::hidden)']],
    recorder:[['            ctx.toolReturned(getToolDefinition().name(), result);\n', '']],
    context:[['returnedTransactionIds.add(transactionId);', 'returnedTransactionIds.remove(transactionId);'], ['knownIds()', 'allIds()'],
      ['steps.stream().filter(Objects::nonNull)', 'steps.stream().filter(Objects::nonNull).distinct()'],
      ['        steps.add(step);', '        if (!steps.contains(step)) steps.add(step);'], ['        addStep(RunTrace.GuardStep.of(d));', '        if (d.decision() == GuardDecision.Decision.BLOCKED) addStep(RunTrace.GuardStep.of(d));'],
      ['return Set.copyOf(returnedTransactionIds);', 'return Set.of();'],
      ['        steps.add(null);', '        returnedTransactionIds.clear();\n        steps.add(null);'],
      ['    public void addGuard(', '    public void addStep(RunTrace.GuardStep step) {\n    }\n\n    public void addGuard(']],
    trace:[['out.add(type.cast(s));', 'out.add(0, type.cast(s));']],
    controller:[['t.answer(), t.citations(),', 'null, t.citations(),'], ['GuardStep.class).stream()', 'GuardStep.class).stream().distinct()'],
      ['ChatResponseBody.from(assistant.chat(user, request.message(), request.title()))', 'ChatResponseBody.from(assistant.chat(user, request.message(), request.title())).brief()']], checker:[['public static Result check(', 'public static Result verify(']]
  }
  for (const [name, changes] of Object.entries(edits)) for (const [from, to] of changes) {
    assert.ok(files[name].includes(from), name+': '+from)
    assert.throws(() => readAnswers({ ...files, [name]:files[name].replace(from, to) }), /changed\. Review the Fib/, name+': '+to)
  }
})
