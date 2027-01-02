import './style.css'
import './tools.css'
import './shelf.css'
import './questions.css'
import { dollars, parseAmount, burst, run, day, puzzle, challenge, solved, encode, decode, labels, DEFAULT, OPENING, MAX_TRIES } from './tape.js'
import { transport } from './transport.js'
import { junit } from './export.js'
import source from '../engine/target/source.json' with { type: 'json' }
import { settle } from '../engine/target/machine.js'
import { agentDesk } from './desk.js'
import { raceTrack } from './race.js'
import { renderTrials } from './trial-screen.js'
import { renderRetry } from './retry-screen.js'
import { renderSpending } from './spending-screen.js'
import { renderWallets } from './wallets-screen.js'
import { renderReceipts } from './receipts-screen.js'
import { renderComparison } from './compare-screen.js'
import { renderClosed } from './closed-screen.js'
import { renderPages } from './pages-screen.js'
import { renderCache } from './cache-screen.js'
import { renderSession } from './session-screen.js'
import { renderGateway } from './gateway-screen.js'
import { renderOffers } from './offers-screen.js'
import { renderPower } from './power-screen.js'
import { renderLocks } from './locks-screen.js'
import { renderFib } from './fib-screen.js'
import { renderParts } from './parts-screen.js'
import { renderTester } from './tester-screen.js'
import { renderAgain } from './again-screen.js'
import { original, retryPath } from './retry.js'
import { shelf, nameOf, picture } from './shelf.js'
import { questions } from './questions.js'

const $ = selector => document.querySelector(selector)
const dialog = $('#details')
const inputs = $('#inputs')
const machine = { ...DEFAULT }
let mode, goal, tape, result, player, composed, dayCode
const baseRepo = 'https://github.com/PohTeyToe/FinanceFlow/'
const java = baseRepo+'blob/'+source.revision+
  '/backend/transaction-service/src/main/java/com/financeflow/transaction/service/TransactionService.java#L'+source.startLine+'-L'+source.endLine
const testFolder = baseRepo+'tree/'+source.revision+
  '/backend/transaction-service/src/test/java/com/financeflow/transaction/service'
const count = (n, one, many = one+'s') => n + ' ' + (n === 1 ? one : many)
const amountBox = (cents, id, label) => `<span class="money">$<input id="${id}" inputmode="decimal" autocomplete="off" aria-label="${label}" value="${dollars(cents).slice(1)}"></span>`
const validDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && day(0,new Date(value)) === value && value <= day() && value >= '2000-01-01'

function puzzlePath(withKeys) {
  const path = goal.date ? 'daily/'+goal.date : 'puzzle/'+goal.code
  return withKeys ? path+'/'+tape.map(e => e.key).join('') : path
}

function recompute(focus, rerun) {
  clearTimeout(outage)
  const invalid = [...inputs.querySelectorAll('input[inputmode]')].some(field => {
    const bad = parseAmount(field.value) === null
    field.setAttribute('aria-invalid',String(bad))
    return bad
  })
  if ($('#notice')) $('#notice').hidden = !invalid
  $('#ledger').disabled = $('#share').disabled = invalid
  // Until the amount makes sense, the key and the slider have no run to change.
  for (const control of inputs.querySelectorAll('#retry, #tries')) control.disabled = invalid
  player.hold(mode === 'machine' && !invalid)
  if (invalid) {
    $('#total').textContent = '—'
    $('#subtotals').textContent = 'Showing the last valid run.'
    return
  }
  if (mode === 'machine') {
    machine.amount = parseAmount($('#amount').value)
    tape = burst(machine)
    // Two things carry this payment along. More than the wallet holds would be a different payment there, so they start with their own.
    const first = original(machine.amount)
    $('#power-cut').href = '#'+powerPath()
    $('#edit-retry').href = '#'+(machine.amount > OPENING ? 'retry' : retryPath(first, { ...first, note:'Dinner' }))
  } else if (mode === 'compose') {
    tape.forEach((entry,i) => { entry.amount = parseAmount($('#amount'+i).value) })
    composed = tape
  }
  result = run(settle,tape)
  // A list written by hand comes along. From the machine, Shopping starts with its own question.
  if (!goal) $('#track-spending').href = '#spending'+(mode === 'compose' ? '/'+encode(tape)+'/'+'C'.repeat(tape.length) : '')
  // Keep an opened run link reproducible after edits, just like puzzle links.
  if (!goal && location.hash.startsWith('#'+mode+'/')) {
    const hash = '#'+mode+'/'+encode(tape)
    if (hash !== location.hash) history.replaceState(null, '', hash)
  }
  const { paid, copies, total, short } = result
  const tries = count(tape.length, 'try', 'tries')
  const payments = count(paid,'payment')
  const won = goal && solved(goal, result)
  const heading = goal ? (won ? 'Ledger balanced!' : 'Pay exactly '+dollars(goal.total)+'.') : tries + '. ' + payments + '.'
  $('#headline').textContent = heading
  $('#headline').classList.toggle('compact', heading.length > 20)
  $('#subtotals').innerHTML = goal ? `<span>${count(copies,'copy','copies')} of ${goal.copies} needed</span><strong class="match">${won ? 'Solved' : dollars(goal.total)+' target'}</strong>` :
    `<span></span><span><span id="left"></span> of ${dollars(OPENING)} left</span>`
  $('#hint').textContent = goal ? (won ? 'Solved.' :
      'Get ' + count(goal.copies,'copy','copies') + ' too. The same key and amount makes a copy.')
    : mode === 'compose' ? 'The same key and amount gets the first answer again.'
    : short && !paid ? 'That costs more than the wallet holds. Try '+dollars(OPENING)+' or less.'
    : tape.length === 1 ? 'Slide to try again.'
    : copies ? 'Pull the key that stops repeats.'
    : short ? count(short,'attempt')+' failed. The wallet ran low.'
    : 'Put the key back.'
  $('#ledger').textContent = won ? 'Share solution' : 'Ledger'
  // Said once, with the final numbers, however long the press takes to show them.
  $('#said').textContent = heading+' '+dollars(total)+' paid, '+dollars(result.balance)+' left.'
  $('#ledger').onclick = won ? () => showShare(true) : showLedger
  if (goal) {
    $('#inspect').onclick = showLedger
    $('#inspect').hidden = !won
    $('#guide').hidden = !!won
  }
  for (const [i, event] of result.events.entries()) {
    const status = $('#status'+i)
    if (status) {
      status.dataset.kind = event.status
      status.textContent = labels[event.status]
    }
  }
  player.pose(tape[0].key !== '_',true,true)
  player.update(result, focus, rerun)
}

let outage
const powerPath = () => machine.amount > OPENING ? 'power' : 'power/t'+(machine.reuse ? 'A' : '_')+machine.amount+',5'

// The switch on the slip and the key on the machine are the same thing.
function turnKey(isIn) {
  if (mode !== 'machine') return
  machine.reuse = isIn
  $('#retry').setAttribute('aria-checked',String(isIn))
  recompute(undefined,true)
}

function renderMachine() {
  inputs.innerHTML = `<div class="field">
      <div class="line"><label for="amount">Amount</label>${amountBox(machine.amount, 'amount','Amount')}</div>
      <p id="notice" hidden>Enter $0.01 to $999.99, with up to two decimal places.</p>
    </div>
    <div class="field">
      <div class="line"><label for="tries">Tries</label><output for="tries"></output></div>
      <input class="range" id="tries" type="range" min="1" max="${MAX_TRIES}" value="${machine.count}">
    </div>
    <div class="line retry">
      <label for="retry">Retry key</label>
      <button class="switch" role="switch" id="retry" aria-checked="${machine.reuse}" aria-label="Retry key"></button>
    </div>`
  $('#retry').onclick = () => turnKey(!machine.reuse)
  $('#amount').oninput = () => recompute()
  function updateTries(focus) {
    machine.count = Number($('#tries').value)
    $('#tries').style.setProperty('--used', ((machine.count-1)/(MAX_TRIES-1)*100)+'%')
    $('output').textContent = machine.count
    recompute(focus)
  }
  $('#tries').oninput = () => updateTries(+$('#tries').value - 1)
  updateTries()
}

function renderEditor() {
  inputs.innerHTML = (goal?.date ? `<div class="date">
    <button id="previous" aria-label="Previous puzzle" ${dayCode === '2000-01-01' ? 'disabled':''}>‹</button>
    <span class="day">${dayCode}</span>
    <button id="next" aria-label="Next puzzle" ${dayCode === day() ? 'disabled':''}>›</button></div>` : '') +
    tape.map(({ amount, key },i) => `<div class="row">
      ${goal ? '<b>'+dollars(amount)+'</b>' : amountBox(amount,'amount'+i,'Amount '+(i+1))}
      <div role="group" aria-label="Key for attempt ${i+1}" class="keys">
      ${(goal ? ['A','B','C'] : ['A','B','C','_']).map(k =>
        `<button class="kbtn" data-index="${i}" data-key="${k}" aria-label="Attempt ${i+1}, ${k === '_' ? 'no key' : 'key '+k}" aria-pressed="${k===key}">${k==='_'?'–':k}</button>`).join('')}</div>
      <span class="status" id="status${i}"></span>
    </div>`).join('') +
    (goal ? `<button id="guide" class="micro">Give me a hint</button><button id="inspect" class="micro">Ledger</button>` :
      `<p id="notice" hidden>Use $0.01 to $999.99 and up to two decimal places.</p>
      <div class="buttons"><button id="remove" ${tape.length===1?'disabled':''}>− Last</button>
        <span class="micro">– No key</span><button id="add" ${tape.length===MAX_TRIES?'disabled':''}>+ Attempt</button></div>`)
  for (const field of inputs.querySelectorAll('input')) field.oninput = () => {
    recompute(Number(field.id.slice('amount'.length)))
    $('#add').disabled = $('#ledger').disabled || tape.length === MAX_TRIES
    $('#remove').disabled = $('#ledger').disabled || tape.length === 1
  }
  for (const btn of inputs.querySelectorAll('.kbtn')) btn.onclick = () => {
    tape[+btn.dataset.index].key = btn.dataset.key
    for (const peer of btn.parentElement.children) peer.ariaPressed = String(peer === btn)
    recompute(+btn.dataset.index)
    // Reopening the original challenge in this tab must clear a previous solution.
    if (goal) history.replaceState(null, '', '#'+puzzlePath(true))
  }
  if (goal) {
    if (goal.date) {
      $('#previous').onclick = () => { location.hash = 'daily/'+day(-1,new Date(dayCode)) }
      $('#next').onclick = () => { location.hash = 'daily/'+day(1,new Date(dayCode)) }
    }
    $('#guide').onclick = () => {
      const i = goal.answer.findIndex((entry,i) => entry.key !== tape[i].key)
      if (i >= 0) inputs.querySelector(`[data-index="${i}"][data-key="${goal.answer[i].key}"]`).click()
    }
  } else {
    $('#add').onclick = () => { tape.push({ ...tape.at(-1) }); renderEditor(); $('#amount'+(tape.length-1)).focus() }
    $('#remove').onclick = () => { tape.pop(); renderEditor(); $('#remove').focus() }
  }
  recompute()
}

// Month end brings its own calendar code, so it loads when someone opens it.
async function openMonths(code, tools) {
  $('#share').disabled = true
  if (!$('#month-stage').childElementCount) $('#month-stage').innerHTML = '<p role="status">Loading the calendar…</p>'
  const asked = location.hash
  try {
    const { renderMonths } = await import('./months-screen.js')
    if (location.hash === asked) { renderMonths(code, tools); dress('month'); land() }
  } catch (error) {
    console.error(error)
    if (location.hash === asked) $('#month-stage').innerHTML = '<p role="status">The calendar didn’t load. Reload the page to try again.</p>'
  }
}

const experiments = { spending:(code, tools) => { const [tape, recipients] = code.split('/'); renderSpending(tape,recipients,tools) }, compare:renderComparison, receipts:renderReceipts, wallets:renderWallets, retry:renderRetry, closed:renderClosed, pages:renderPages, cache:renderCache, session:renderSession, gateway:renderGateway, confirm:renderOffers, month:openMonths, power:renderPower, locks:renderLocks, fib:renderFib, parts:renderParts, tester:renderTester, again:renderAgain }
const machineViews = Object.keys(experiments)
let leaveView
function route() {
  dialog.close()
  $('#thing').hidden = true
  $('#shelf').hidden = true
  leaveView?.()
  leaveView = undefined
  clearTimeout(outage)
  player.settle()
  document.body.classList.remove('asking')
  verdict = undefined
  guessing = false
  const [view, a, b] = location.hash.slice(1).split('/')
  const stages = ['race','trials',...machineViews]
  $('main').hidden = stages.includes(view)
  for (const name of stages) $(name === 'trials' ? '#trial-stage' : '#'+name+'-stage').hidden = view !== name
  if (machineViews.includes(view)) {
    document.body.dataset.mode = mode = view
    highlightMode()
    player.sync()
    window.scrollTo(0,0)
    present(view)
    // A link to a run opens that run. The machine's own things ask first, and keep its payment for the answer.
    const linked = location.hash.slice(view.length+2), code = linked || history.state?.code
    if (!answered.has(view) && (!linked || fromShelf)) return ask(view, code)
    return open(view, code || questions[view].run)
  }
  if (view === 'trials') {
    document.body.dataset.mode = mode = 'trials'
    document.title = 'Trials · FinanceFlow'
    highlightMode()
    player.sync()
    $('#share').disabled = false
    $('#share').onclick = () => showShare(false,'trials')
    return renderTrials(show)
  }
  if (view === 'race') {
    document.body.dataset.mode = mode = 'race'
    document.title = 'Race · FinanceFlow'
    highlightMode()
    player.sync()
    $('#share').disabled = false
    leaveView = raceTrack(a,showShare,show)
    return
  }
  $('#decision').hidden = view !== 'agent'
  $('.paper').hidden = view === 'agent'
  $('#share').disabled = false
  $('#share').onclick = () => showShare()
  if (view === 'agent') {
    document.body.dataset.mode = mode = 'agent'
    document.title = 'Agent · FinanceFlow'
    player.hold(false)
    player.pose(true,true,false)
    highlightMode()
    return agentDesk({ key:a, show, player, share:showShare })
  }
  goal = view === 'puzzle' ? challenge(settle, a) : null
  mode = goal ? 'puzzle' : ['compose','daily'].includes(view) ? view : 'machine'
  highlightMode()
  if (mode === 'daily' || goal) {
    if (!goal) {
      dayCode = validDay(a) ? a : day()
      goal = puzzle(settle, dayCode)
    }
    tape = goal.initial
    if (/^[ABC]+$/.test(b) && b.length === tape.length) tape.forEach((entry,i) => { entry.key = b[i] })
  } else if (mode === 'compose') {
    tape = decode(a || '') || composed || decode('A6000,A6000,A8000,B8000,C2000')
  } else if (a) {
    const parsed = decode(a)
    if (parsed && parsed.every(e => e.amount === parsed[0].amount && e.key === parsed[0].key)
      && ['A','_'].includes(parsed[0].key)) {
      Object.assign(machine,{ amount:parsed[0].amount, count:parsed.length, reuse:parsed[0].key === 'A' })
    }
  }
  document.body.dataset.mode = mode
  $('#ticket').textContent = goal ? 'Set the keys' : mode === 'compose' ? 'Your requests' : ''
  document.title = (goal ? 'Puzzle' : mode === 'compose' ? 'Composer' : 'The Retry Machine')+' · FinanceFlow'
  // A run written by hand can only go shopping. The others start from the slip.
  $('#shelf').hidden = !!goal
  for (const link of $('#shelf').children) link.hidden = mode !== 'machine' && link.dataset.view !== 'spending'
  player.hold(mode === 'machine')
  if (mode === 'machine') renderMachine()
  else renderEditor()
  if (view === 'puzzle' && !goal) $('#hint').textContent = 'That puzzle can’t be solved under the bank’s rules today. Here’s the machine instead.'
}

// The thing from the shelf stands beside its experiment. It's also the way back.
function present(view) {
  const thing = $('#thing')
  thing.innerHTML = picture(view)+'<span>'+nameOf(view)+'</span>'
  thing.ariaLabel = nameOf(view)+'. Back to the machine'
  thing.hidden = false
  document.title = nameOf(view)+' · The Retry Machine'
}

function open(view, code) {
  const leave = experiments[view](code, { show, share:showShare, saveTest, java })
  if (view === 'power') leaveView = leave
  // The calendar isn't there yet. It dresses itself.
  if (view !== 'month') dress(view)
}

// Guess first. The answer starts the run that settles it.
const answered = new Set()
let verdict, guessing = false
// The link just taken from the shelf or the plug. The same link from anywhere else is somebody's run.
let taken = '', fromShelf = false
function ask(view, code) {
  const { ask, set, answers, run } = questions[view], stage = $('#'+view+'-stage')
  // Kept with the page, so Back, Forward and a reload still ask about the same payment.
  history.replaceState(code ? { code } : null, '', '#'+view)
  document.body.classList.add('asking')
  stage.innerHTML = `<section class="question"><h1>${ask}</h1><p>${set}</p>
    <div class="answers" role="group" aria-label="Your guess">${answers.map(text => `<button>${text}</button>`).join('')}</div>
    <button class="skip">Just show me</button></section>`
  $('#share').disabled = false
  $('#share').onclick = () => showShare(false, view)
  // This click ends here, or the run it opens would take it for the visitor's first change.
  const guessed = guess => event => { event.stopPropagation(); answer(view, code || run, guess) }
  for (const b of stage.querySelectorAll('.answers button')) b.onclick = guessed(b.textContent)
  stage.querySelector('.skip').onclick = guessed()
}

function answer(view, code, guess) {
  if (location.hash !== '#'+view) return
  answered.add(view)
  const turn = () => {
    // Back or another link got here first.
    if (location.hash !== '#'+view) return
    document.body.classList.remove('asking')
    const stage = $('#'+view+'-stage')
    stage.replaceChildren()
    // The second half of a double tap must not land on whatever stands there now.
    stage.style.pointerEvents = 'none'
    setTimeout(() => { stage.style.pointerEvents = '' }, 500)
    verdict = guess
    guessing = true
    landing = view
    open(view, code)
    scrollTo(0,0)
    if (view !== 'month') land()
  }
  if (!document.startViewTransition || still.matches || document.hidden) return turn()
  const thing = $('#thing img')
  thing.style.viewTransitionName = 'thing'
  const change = document.startViewTransition(turn)
  change.finished.finally(() => { thing.style.viewTransitionName = '' })
  change.ready.catch(() => {})
}

function dress(view) {
  const stage = $('#'+view+'-stage'), more = stage.querySelector('.more')
  for (const link of document.querySelectorAll('.next-experiment:not(:has(img))')) link.insertAdjacentHTML('afterbegin',picture(link.hash.slice(1)))
  const { right, run, so, why } = questions[view], plain = guessing
  // Someone's own run shows the settings that made it.
  if (more && !plain && location.hash !== '#'+view+'/'+run && !stage.querySelector('.examples [aria-pressed=true]')) more.open = true
  guessing = false
  if (verdict === undefined && !plain) return
  // First the answer in plain words. The experiment's own come back with the first change.
  const heading = stage.querySelector('h1'), said = plain ? [[heading, so], [heading.nextElementSibling, why]] : []
  const own = said.map(([line]) => line.innerHTML)
  for (const [line, text] of said) line.textContent = text
  // The thing holds up the verdict until then too.
  const label = $('#thing span')
  if (verdict !== undefined) {
    const text = verdict === right ? 'You called it' : 'You said '+verdict
    label.className = verdict === right ? 'right' : 'wrong'
    label.textContent = (verdict === right ? '✓ ' : '✕ ')+text
    heading.ariaDescription = text+'.'
  }
  verdict = undefined
  const done = new AbortController()
  const change = event => {
    if (!event.target.closest(event.type === 'pointerdown' ? '.plug' : 'button, input, select, tr:has([data-tap])')) return
    done.abort()
    if (label.isConnected) { label.className = ''; label.textContent = nameOf(view) }
    heading.ariaDescription = null
    // It may have written its own by now.
    said.forEach(([line, text], i) => { if (line.textContent === text) line.innerHTML = own[i] })
  }
  for (const kind of ['click','input','pointerdown']) stage.addEventListener(kind, change, { signal:done.signal })
}

// Opening an experiment carries its thing from the shelf to its new place, and back again.
const still = matchMedia('(prefers-reduced-motion: reduce)')
let shown = '', left = { top:0 }, landing = '', opened = ''
// Focus goes along to the new headline, once it's there. New Year's calendar loads a moment later.
function land() {
  const heading = landing && $('#'+landing+'-stage h1')
  if (!heading) return
  landing = ''
  heading.tabIndex = -1
  heading.focus({ preventScroll:true })
}
function travel() {
  landing = ''
  const to = location.hash.slice(1).split('/')[0], from = shown, home = !machineViews.includes(to)
  const place = view => $('#shelf [data-view="'+view+'"]')
  const opener = document.activeElement?.closest?.('#shelf a, #thing, .next-experiment')
  shown = to
  if (place(to)) opened = to
  fromShelf = taken === location.hash
  taken = ''
  if (!home && !machineViews.includes(from)) left = { top:scrollY }
  function arrive() {
    route()
    if (home && machineViews.includes(from) && mode === 'machine') {
      scrollTo(0,left.top)
      // Some experiments open from another one. Those go back to the last thing taken off the shelf.
      if (opener) (place(from) ?? place(opened) ?? $('#shelf a')).focus({ preventScroll:true })
    } else if (opener && !home) {
      landing = to
      if (to !== 'month' || document.body.classList.contains('asking')) land()
    }
  }
  const start = machineViews.includes(from) ? $('#thing') : place(to)
  if (from === to || !document.startViewTransition || still.matches || document.hidden || !(machineViews.includes(from) || !home)) return arrive()
  // Only the thing that moves gets the shared name, once on each side.
  const carry = start?.querySelector('img')
  if (carry && carry.getBoundingClientRect().top < innerHeight) carry.style.viewTransitionName = 'thing'
  const change = document.startViewTransition(() => {
    if (carry) carry.style.viewTransitionName = ''
    arrive()
    const end = (home ? place(from) : $('#thing'))?.querySelector('img')
    if (end) end.style.viewTransitionName = 'thing'
    change.finished.finally(() => { if (end) end.style.viewTransitionName = '' })
  })
  change.ready.catch(() => {})
}

function highlightMode() {
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === '#'+mode) a.setAttribute('aria-current','page')
    else a.removeAttribute('aria-current')
  }
}

function show(title, body) {
  $('#dialog-title').textContent = title
  $('#detail-body').innerHTML = body
  dialog.showModal()
  dialog.scrollTop = 0
  player.sync()
}

function showLedger() {
  const details = {
    paid: 'A new debit and credit.',
    repeat: 'Same key and amount. The first receipt comes back.',
    conflict: 'That key already belongs to a different payment.',
    short: 'Too little money left. With a key, that no is final.',
    refused: 'The bank already said no to this key. It says the same thing again.'
  }
  show('Transfer ledger', `<p class="description">Wallet starts at ${dollars(OPENING)}. Till starts at $0. Tap a row to stop the press there.</p>
    <div class="ledger grid micro"><span>Key</span><span>Ask</span><span>Result</span><span>Wallet</span><span>Till</span></div>
    ${result.events.map(({amount,key,status,ref,wallet,till},i) => `
      <button class="grid ledger-entry" data-step="${i}" title="${details[status]}">
        <span>${key==='_'?'–':key}</span><span>${dollars(amount)}</span>
        <span data-kind="${status}">${labels[status]}${ref ? ' #'+ref : ''}</span>
        <span>${dollars(wallet)}</span><span>${dollars(till)}</span>
      </button>`).join('')}
    <div class="legend">${[...new Set(result.events.map(e=>e.status))].map(status=>`<p><b>${labels[status]}.</b> ${details[status]}</p>`).join('')}</div>
    <div class="buttons"><button id="edit">Edit requests</button><button id="test">Save JUnit test</button></div>`)
  for (const row of dialog.querySelectorAll('[data-step]')) row.onclick = () => { player.seek(+row.dataset.step); dialog.close() }
  $('#edit').onclick = () => { dialog.close(); location.hash = 'compose/'+encode(tape) }
  $('#test').onclick = () => saveTest(result)
}

function showHow() {
  show('How it works', `<p class="description">Your browser runs the <a class="java" target="_blank" rel="noopener" href="${java}">Java transfer methods</a> one request at a time with fictional accounts in memory. Receipt numbers are local. The JUnit test in the ledger checks this run against Spring and PostgreSQL.</p>
    <details><summary>Run the test</summary><p>In a clean FinanceFlow clone, run <code>git switch --detach ${source.revision}</code>. Put PressPostgresTest.java in the <a href="${testFolder}" target="_blank" rel="noopener">service test folder</a>. With Docker and Java ${source.java}, run <code>mvn -Dtest=PressPostgresTest test</code> in backend/transaction-service.</p></details>`)
}

function saveTest(...runs) {
  const link = document.createElement('a')
  link.download = 'PressPostgresTest.java'
  link.href = URL.createObjectURL(new Blob([junit(runs,source.revision)], { type:'text/plain;charset=utf-8' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

function showShare(solution = false, custom = '') {
  const base = location.origin + location.pathname + '#'
  const path = custom || (goal ? puzzlePath(solution) : mode+'/'+encode(tape))
  const url = base + path
  const unsolved = !solution && /^(daily|puzzle)\//.test(path)
  const original = mode === 'agent' || mode === 'race'
  const asks = custom === mode && mode in questions
  show(asks ? 'Share this question' : mode === 'trials' ? 'Share Transfer Trials' : original ? 'Share recording' : solution ? 'Share solution' : unsolved ? 'Share puzzle' : 'Share this run', `
    <p class="description">${mode === 'race' ? 'This opens the same scenario. Save the trace for the exact times and receipt IDs from this build.' : original ? 'This opens the original proposal. Your edits and confirmation stay here.' : unsolved ? 'This link contains the puzzle without a solution.' : 'The link includes your amounts and keys. Anyone with it can rerun the transfers.'}</p>
    <input id="url" aria-label="Share link" readonly>
    <button class="primary" id="copy">Copy link</button>
    ${mode in questions && !asks ? '<button id="challenge">Share the question instead</button>' : ''}
    ${goal && solution ? '<button id="challenge">Share without my solution</button>' : ''}
    ${mode === 'compose' && !custom ? '<button id="challenge">Turn this run into a puzzle</button><p id="reason" aria-live="polite"></p>' : ''}
    <details><summary>Embed this on a site</summary><p>Copy the interactive version for a lesson or post.</p>
      <textarea id="embed" aria-label="Embed code" rows="4" readonly></textarea></details>`)
  $('#url').value = url
  if (mode === 'compare') $('#detail-body .description').textContent = 'Replay the same amount, attempt count and retry key setting on three separate wallets.'
  if (mode === 'receipts') $('#detail-body .description').textContent = 'Replay the payments, the chosen retry and the new purchase with the same fictional wallet.'
  if (mode === 'wallets') $('#detail-body .description').textContent = 'Replay both amounts, the order of payments and Jo’s retry key setting.'
  if (mode === 'closed') $('#detail-body .description').textContent = 'Replay both amounts, when Jo retries and which key the retry uses.'
  if (mode === 'pages') $('#detail-body .description').textContent = 'Replay the Cafe amount, the retry key, the page size and when Jo retries.'
  if (mode === 'cache') $('#detail-body .description').textContent = 'Replay the Cafe amount, the retry key and rule, and the time of every step.'
  if (mode === 'session') $('#detail-body .description').textContent = 'Replay every step on both devices, the lost replies and which version of the app Jo uses.'
  if (mode === 'gateway') $('#detail-body .description').textContent = 'Replay the delay, the other customers, every tap and what the app does when no answer comes.'
  if (mode === 'confirm') $('#detail-body .description').textContent = 'Replay every yes and no, what happened to the bank’s answers and the starting balance.'
  if (mode === 'month') $('#detail-body .description').textContent = 'Replay the city, the server’s clock, the retry and the time of every step.'
  if (mode === 'power') $('#detail-body .description').textContent = 'Replay the amount, the key, how the bank saves and every power cut.'
  if (mode === 'locks') $('#detail-body .description').textContent = 'Replay both amounts, how the bank locks and whose payment took each step.'
  if (mode === 'parts') $('#detail-body .description').textContent = 'Replay the amount, the timing and which of the bank’s parts are out.'
  if (mode === 'tester') $('#detail-body .description').textContent = 'Replay the three checks on the same bank. A result from someone’s own API shows only how each check went.'
  if (mode === 'again') $('#detail-body .description').textContent = 'Replay the button, how often Jo taps it and whether Jo looks first.'
  if (mode === 'fib') $('#detail-body .description').textContent = 'Replay what the AI looked up, what it said and which receipts it showed.'
  if (mode === 'spending') $('#detail-body .description').textContent = 'The link includes every amount, retry key and recipient. Anyone can replay the statement.'
  if (mode === 'retry') $('#detail-body .description').textContent = 'This link repeats both requests with the same fictional accounts, amounts, keys and notes.'
  if (mode === 'trials') $('#detail-body .description').textContent = 'Send the exercise. Your answers and imported files stay on this device.'
  if (asks) $('#detail-body .description').textContent = 'They guess first. Then the run shows them.'
  $('#url').onclick = () => $('#url').select()
  $('#embed').value = '<iframe title="FinanceFlow retry machine" width="100%" height="'+(mode === 'month' ? 1400 : 820)+'" loading="lazy" src="'+url+'"></iframe>'
  $('#embed').onclick = () => $('#embed').select()
  $('#copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(url)
      $('#copy').textContent = 'Copied!'
    } catch {
      $('#url').select()
      $('#copy').textContent = 'Link selected. Copy to share.'
    }
  }
  if ($('#challenge')) $('#challenge').onclick = () => {
    if (mode in questions) {
      showShare(false,mode)
      return $('#copy').focus()
    }
    if (goal) return showShare()
    const code = [tape.map(item=>item.amount).join(','),result.total,result.copies].join('-')
    if (challenge(settle,code)) return showShare(false,'puzzle/'+code)
    $('#reason').textContent = 'Use 2 to 7 requests with A, B or C. The total or copy count must change if all keys are A.'
  }
}

try {
  $('#shelf').innerHTML = Object.entries(shelf).map(([view, { id, name, ask, to }]) =>
    `<a id="${id}" data-view="${view}" href="#${to}" aria-label="${name}. ${ask}" title="${ask}" draggable="false">${picture(view)}<span>${name}</span></a>`).join('')
  $('#shelf').onclick = event => {
    const link = event.target.closest('a')
    if (link && mode === 'machine' && !(event.ctrlKey || event.metaKey || event.shiftKey)) taken = link.hash
  }
  $('#how').onclick = showHow
  player = transport({
    onKey: turnKey,
    // The press is dark. Give it a moment, then show what a power cut does to this payment, unless the plug goes back in.
    onPlug: isIn => {
      clearTimeout(outage)
      const path = powerPath()
      if (!isIn) outage = setTimeout(() => { location.hash = path; taken = location.hash },still.matches ? 0 : 650)
    },
    onTill: cents => {
      if (!result || $('#ledger').disabled) return
      // Total and wallet move together, so the two always add up.
      const show = (at, text) => { if (at && at.textContent !== text) at.textContent = text }
      show($('#total-label'),cents === null ? 'Total paid' : 'Paid so far')
      show($('#total'),dollars(cents ?? result.total))
      show($('#left'),dollars(cents === null ? result.balance : OPENING-cents))
    }
  })
  shown = location.hash.slice(1).split('/')[0]
  route()
  addEventListener('hashchange',travel)
} catch (error) {
  console.error(error)
  $('#headline').textContent = 'The press stopped.'
  $('#hint').textContent = 'Reload to try the transfer code again.'
}
