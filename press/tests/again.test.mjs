import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BUTTONS, EXAMPLES, MAX_TAPS, belongings, ending, everyButton, pressAgain, readAgain, story, tally } from '../src/again.js'
import { againJunit, serviceOf } from '../src/again-export.js'
import { againFiles, checkAgain } from '../engine/again.mjs'
import { againRuns } from './again-fixtures.mjs'

const play = code => pressAgain(readAgain(code))
const ends = code => { const run = play(code); return run.lanes.map(lane => ending(run.settings, lane.end)) }
const heard = code => play(code).lanes.map(lane => lane.heard?.status)

test('each button ends where the Java code leaves it', () => {
  assert.deepEqual(ends('o10000,2'), ['1 account', '2 accounts', '2 accounts'])
  assert.deepEqual(play('o10000,2').lanes[1].end.accounts, [{ name:'Savings', cents:10000 }, { name:'Savings', cents:10000 }])
  assert.deepEqual(ends('o0,4'), ['1 account', '4 accounts', '4 accounts'])
  assert.deepEqual(ends('pA6000,4'), ['Paid once', 'Paid once', 'Paid once'])
  assert.deepEqual(ends('p_6000,3'), ['Paid once', 'Paid 3 times', 'Paid 3 times'])
  assert.deepEqual(ends('s,3'), ['1 login', '1 login', '1 login'])
  assert.deepEqual(ends('c,2'), ['Closed', 'Closed', 'Closed'])
  assert.deepEqual(ends('r,4'), ['Named Rent', 'Named Rent', 'Named Rent'])
  // The late one wins over the name Jo picked last.
  assert.deepEqual(ends('m,2'), ['Named Trips', 'Named Trips', 'Named Rent'])
})

test('the last tap hears what the bank says to it', () => {
  assert.deepEqual(heard('pA6000,2'), ['paid', 'repeat', 'paid'])
  assert.deepEqual(heard('c,2'), ['closed', 'missing', 'closed'])
  assert.deepEqual(heard('s,2'), ['joined', 'taken', 'joined'])
  assert.deepEqual(heard('o10000,2'), ['opened', 'opened', 'opened'])
  // A late tap is refused too, but nobody hears that.
  assert.deepEqual(play('c,3').lanes[2].steps.map(step => [step.tap, step.status, step.heard]), [[3, 'closed', true], [1, 'missing', false], [2, 'missing', false]])
})

test('looking first only helps when just the answer got lost', () => {
  assert.deepEqual(ends('o10000,2l'), ['1 account', '1 account', '2 accounts'])
  assert.deepEqual(ends('p_6000,4l'), ['Paid once', 'Paid once', 'Paid 4 times'])
  for (const act of ['o10000', 'pA6000', 's', 'c', 'r']) for (const taps of [2, 3, 4]) {
    const [never, lost, slow] = play(act+','+taps+'l').lanes
    assert.deepEqual([never.looked, lost.looked, slow.looked], ['nothing', 'there', 'nothing'])
    assert.deepEqual([never.stopped, lost.stopped, slow.stopped], [false, true, false])
    // Jo stops after the first tap and hears nothing.
    assert.deepEqual([lost.order, lost.heard], [[1], undefined])
  }
})

test('every run opens from its link, and its words are true', () => {
  const codes = Object.values(EXAMPLES).concat('p_6000', 'o0', 'o99999', 'pA1', 'p_10000')
  for (const code of codes) for (let taps = 2; taps <= MAX_TAPS; taps++) for (const look of ['', 'l']) {
    if (code === 'm' && look) continue
    const at = code+','+taps+look, run = play(at), { lanes, safe } = run
    assert.equal(run.path, 'again/'+at)
    assert.deepEqual(play(run.path.split('/')[1]), run)
    for (const lane of lanes) assert.ok(belongings(run.settings, lane.end).length <= MAX_TAPS)
    const { title, reason } = story(run), text = title+' '+reason, worst = Math.max(...lanes.map(({ end }) => end.accounts?.length ?? end.paid ?? 0))
    assert.doesNotMatch(text, /undefined|null|NaN/, at)
    assert.equal(/Not safe|isn’t enough|can win/.test(title), !safe, at)
    for (const [claim, holds] of [
      [/Up to (\d) accounts/, worst === +/Up to (\d)/.exec(text)?.[1]], [/twice/, worst === 2], [/can pay (\d) times/, worst === +/pay (\d) times/.exec(text)?.[1]],
      [/the last one hears/, lanes.some(lane => ['missing', 'taken'].includes(lane.heard?.status))], [/copy of the receipt/, lanes.some(lane => lane.steps.some(step => step.status === 'repeat')) || look],
      [/and stops/, lanes[1].stopped], [/It helps if only the answer got lost/, lanes[1].ok && !lanes[2].ok], [/arrives last and takes over/, lanes[2].end.accounts?.[0]?.name === 'Rent']
    ]) if (claim.test(text)) assert.ok(holds, at+': '+text)
  }
  assert.equal(tally(everyButton()), '6 things Jo can do. 4 are safe to try again.')
  assert.deepEqual(everyButton().filter(run => !run.safe).map(run => BUTTONS[run.settings.act].name), ['Open account', 'Change of mind'])
})

test('invalid links fall back to the first example', () => {
  for (const code of ['', 'o10000', 'o10000,1', 'o10000,5', 'o010,2', 'o100000,2', 'p6000,2', 'pA0,2', 'pA10001,2', 'pB6000,2', 'x,2', 'm,2l', 'c,2x', 's100,2'])
    assert.equal(play(code).path, 'again/o10000,2', code)
  for (const bad of [{ act:'x' }, { key:'B' }, { taps:1 }, { taps:5 }, { amount:null }, { amount:-1 }, { amount:100000 }, { act:'m', look:true }, { act:'p', amount:0 }, { act:'p', amount:10001 }])
    assert.throws(() => pressAgain({ ...readAgain(), ...bad }), RangeError)
})

test('a download holds one service and every order', () => {
  const text = againJunit([play('c,3')], 'a'.repeat(40))
  assert.match(text, /package com\.financeflow\.account\.service;/)
  assert.equal(text.match(/@Test/g).length, 3)
  assert.match(text, /close\(true\); \/\/ tap 3, the one Jo hears about\n {8}has\(\);\n {8}close\(false\); \/\/ tap 1\n/)
  assert.match(againJunit([play('s,2l')], 'a'.repeat(40)), /package com\.financeflow\.auth\.service;[\s\S]*signUp\(true\); \/\/ tap 1\n {8}logins\(1\); \/\/ Jo looks\. It’s there, so Jo stops\./)
  assert.throws(() => againJunit([play('pA6000,2')], 'a'.repeat(40)))
  assert.throws(() => againJunit([play('c,2'), play('s,2')], 'a'.repeat(40)))
  assert.throws(() => againJunit([play('c,2')], 'main'))
  assert.deepEqual([...new Set(againRuns.map(serviceOf))].sort(), ['account', 'auth'])
})

test('the build stops when a button starts to work another way', () => {
  const files = againFiles()
  checkAgain(files)
  const change = (name, from, to) => {
    assert.ok(files[name].includes(from), from)
    const text = files[name].replace(from, to)
    return { ...files, [name]:text, code:files.code.map(file => file.text === files[name] ? { ...file, text } : file) }
  }
  for (const [i, changed] of [
    change('controller', '            @Valid @RequestBody CreateAccountRequest request,', '            @RequestHeader("Idempotency-Key") String key, @Valid @RequestBody CreateAccountRequest request,'),
    change('service', '    @Transactional\n    public AccountDto createAccount(', '    public AccountDto createAccount('),
    change('service', '                .balance(initialBalance)', '                .balance(BigDecimal.ZERO)'),
    change('schema', 'account_name VARCHAR(100),', 'account_name VARCHAR(100) UNIQUE,'),
    change('schema', 'email VARCHAR(255) NOT NULL UNIQUE,', 'email VARCHAR(255) NOT NULL,'),
    change('schema', 'CREATE INDEX idx_accounts_user ON', 'CREATE UNIQUE INDEX idx_accounts_user ON'),
    change('handler', 'HttpStatus.NOT_FOUND, "Account not found"', 'HttpStatus.GONE, "Account not found"'),
    change('signUpHandler', '"Email already registered"', '"Welcome back"'),
    change('signUp', 'if (userRepository.existsByEmail(email)) {', 'if (false) {'),
    change('page', "message: 'Failed to create account'", "message: 'Check your accounts first'"),
    change('page', "    } catch {\n      setSnackbar({ open: true, message: 'Failed to update", "    } catch {\n      refetch();\n      setSnackbar({ open: true, message: 'Failed to update"),
    change('hooks', 'mutationFn: (data: CreateAccountRequest)', 'retry: 2, mutationFn: (data: CreateAccountRequest)'),
    change('client', "api.post<Account>('/accounts', data)", "api.post<Account>('/accounts', data, { headers: { 'Idempotency-Key': key } })")
  ].entries()) assert.throws(() => checkAgain(changed), /Review the Again model/, 'change '+i)
  checkAgain(change('schema', 'CREATE INDEX idx_accounts_user ON', '-- UNIQUE (user_id) comes later\nCREATE INDEX idx_accounts_user ON'))
})

// Every stylesheet loads at once, so a bare class here would restyle another experiment that uses the same name.
test('the Again styles touch nothing but Again', () => {
  const css = readFileSync(new URL('../src/again.css', import.meta.url), 'utf8').replace(/\/\*[^]*?\*\//g, '').replace(/@keyframes[^{]*\{[^}]*\}\s*\}/g, '')
  const selectors = [...css.matchAll(/([^{}]+)\{/g)].map(found => found[1].trim()).filter(selector => !selector.startsWith('@'))
  assert.ok(selectors.length > 50)
  for (const selector of selectors.flatMap(list => list.split(/,(?![^(]*\))/))) assert.match(selector, /^\s*(?:[#.]again-|\.bad \.again-)/)
})
