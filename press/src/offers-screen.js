import './offers.css'
import { dollars } from './tape.js'
import { ANSWERS, EXAMPLES, MAX_OFFERS, MAX_STEPS, OPENINGS, PRICE, TOP_UP, TTL, clock, explain, headline, outcome, readOffers, trackOffers } from './offers.js'
import { offersJunit } from './offers-export.js'
import source from '../engine/target/source.json' with { type: 'json' }
import facts from '../engine/target/offers.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const blob = (from, to) => 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+'/'+facts.service+'#L'+from+'-L'+to
const states = {
  AWAITING_CONFIRMATION:o => ['Waiting', 'Runs out '+clock(o.until)], SENT:() => ['Sent', 'Can’t say no now'],
  CONFIRMED:() => ['Paid', 'Finished'], REJECTED:() => ['Closed', 'Jo said no'], REFUSED:() => ['Refused', 'Nothing was paid'], EXPIRED:o => ['Ran out', 'At '+clock(o.until)]
}
const actions = { y:s => 'Yes to #'+s.offer, n:s => 'No to #'+s.offer, a:s => s.offer === 1 ? 'Assistant offers' : 'Jo asks again', m:() => 'Money arrives', w:() => 'Jo waits' }

function card(offer, full) {
  const [word, note] = states[offer.state](offer)
  return `<section class="offer" data-state="${offer.state}" aria-label="Offer #${offer.number}">
      <p class="offer-line"><span>Offer #${offer.number}</span><br><b>${dollars(PRICE)}</b> to the Cafe</p>
      <p class="offer-state"><strong>${word}</strong> <span>${note}</span></p>
      <div class="offer-keys">
        <button data-act="y${offer.number}" aria-label="Yes to offer #${offer.number}" ${full ? 'disabled' : ''}>Yes</button>
        <button data-act="n${offer.number}" aria-label="No to offer #${offer.number}" ${offer.state === 'AWAITING_CONFIRMATION' ? '' : 'aria-description="Won’t count now"'} ${full ? 'disabled' : ''}>No</button>
      </div>
    </section>`
}

// The last call between FinanceFlow and the bank.
function wire(step) {
  if (step.op !== 'y' || step.bank === 'none') {
    return `<p class="quiet">${step.op === 'n' ? 'A no never goes to the bank.' : step.op === 'y' ? 'FinanceFlow didn’t call the bank.' : 'Nothing sent this time.'}</p>`
  }
  const got = step.bank !== 'never', back = step.answer !== 'x'
  const said = { paid:'Paid', copy:'Copy of #'+step.receipt, short:'Low funds', still:'Still no' }[step.bank]
  return `<p class="lane"><span>Yes #${step.offer}</span><i class="${got ? 'there' : 'cut'}"><b>${got ? '' : '✕'}</b></i><span>${got ? 'Arrived' : 'Lost'}</span></p>
    <p class="lane back">${got ? `<span>${back ? 'Heard' : 'Not heard'}</span><i class="${back ? 'there' : 'cut'}"><b>${back ? '' : '✕'}</b></i><span>${said}</span>`
      : '<span>–</span><i></i><span>Never asked</span>'}</p>`
}

function bank(run, step) {
  const receipts = run.paidBy.slice(0, step.payments)
  return `<ul aria-label="Receipts">${receipts.map((offer, i) => `<li>Receipt #${i + 1}<span>Offer #${offer}</span></li>`).join('') || '<li class="none">No payments</li>'}</ul>`
}

function download(run) {
  const link = document.createElement('a')
  link.download = 'PressConfirmPostgresTest.java'
  link.href = URL.createObjectURL(new Blob([offersJunit([run], source.revision)], { type:'text/plain;charset=utf-8' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

export function renderOffers(code, { share, java }) {
  let settings = readOffers(code), run, chosen, answer = 'r'
  const past = []
  $('#confirm-stage').innerHTML = `
    <section>
      <div class="eyebrow">Second thoughts · AI offer</div>
      <h1 id="offers-title" aria-live="polite"></h1>
      <p id="offers-reason" aria-live="polite"></p>
      <p class="offers-how">The AI can only make an offer. You answer for Jo. Tap Yes or No.</p>
      <div class="offers-board">
        <div class="next-answer"><p id="answer-label">Next time Jo says yes</p>
          <div role="group" aria-labelledby="answer-label" class="keys choice">${Object.entries(ANSWERS).map(([value, text]) => `<button value="${value}">${text}</button>`).join('')}</div></div>
        <div class="phone" role="region" aria-label="Jo’s app"><h2>Jo’s app</h2>
          <div class="nudges"><button data-act="a">Ask again</button><button data-act="w">Wait ${TTL} min</button><button data-act="m">Add ${dollars(TOP_UP)}</button></div>
          <div class="offer-list"></div>
          <div class="reply"></div>
        </div>
        <div class="bank-side" role="region" aria-label="The bank"><h2>The bank</h2>
          <div class="wire"></div><div class="totals"></div><div class="till"></div></div>
      </div>
      <p class="offers-start">No model runs here, so every offer is the same. FinanceFlow has no screen for this yet. The buttons stand in for its confirm and reject calls.</p>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="What happened">
        <div class="ticket-header"><h2>What happened</h2><button id="offers-undo">Undo</button></div>
        <div class="examples" role="group" aria-label="Examples">${Object.keys(EXAMPLES).map(name => `<button>${name}</button>`).join('')}</div>
        <ol class="offer-steps"></ol>
        <div class="offer-foot"><p class="offer-note"></p><button id="offers-clear">Start over</button></div>
        <div class="field"><p id="opening-label">Checking starts with</p>
          <div role="group" aria-labelledby="opening-label" class="keys choice" id="offers-opening">${OPENINGS.map(cents => `<button value="${cents}">${dollars(cents)}</button>`).join('')}</div></div>
        <button id="share-offers" class="primary">Share this run <span>↗</span></button>
        <div class="buttons"><a href="${blob(facts.confirmStart, facts.confirmEnd)}" target="_blank" rel="noopener">Java yes ↗</a>
          <a href="${blob(facts.rejectStart, facts.rejectEnd)}" target="_blank" rel="noopener">Java no ↗</a>
          <a href="${java}" target="_blank" rel="noopener">Java transfer ↗</a>
          <button id="offers-test">Save JUnit test ↓</button></div>
        <div class="paper-note">Fictional accounts · Local replay</div>
      </section>
    </div>`

  function update(index) {
    run = trackOffers(settings)
    history.replaceState(null, '', '#'+run.path)
    for (const b of $('#confirm-stage .examples').children) b.ariaPressed = String('confirm/'+EXAMPLES[b.textContent] === run.path)
    for (const b of $('#offers-opening').children) b.ariaPressed = String(+b.value === settings.opening)
    $('#offers-undo').disabled = !past.length
    $('#offers-clear').disabled = !settings.steps.length
    $('.offer-steps').innerHTML = run.steps.map((step, i) => `<li><button data-step="${i}"><span>${clock(step.at)}</span><b>${actions[step.op](step)}</b><em>${outcome(step)}</em></button></li>`).join('')
    for (const b of document.querySelectorAll('[data-step]')) b.onclick = () => { chosen = +b.dataset.step; paint() }
    chosen = index ?? run.steps.length - 1
    paint()
  }
  function paint() {
    const step = run.steps[chosen], full = chosen === MAX_STEPS, held = document.activeElement?.dataset?.act
    $('#offers-title').innerHTML = headline(step).split(/(?<=\.) /).map(text => `<span>${text}</span>`).join(' ')
    $('#offers-reason').textContent = explain(run, chosen)
    $('.offer-list').innerHTML = step.offers.map(offer => card(offer, full)).join('')
    $('.wire').innerHTML = wire(step)
    $('.totals').innerHTML = `<p>Checking <b>${dollars(step.checking)}</b></p><p>Cafe <b>${dollars(step.cafe)}</b></p>`
    $('.till').innerHTML = bank(run, step)
    $('.reply').innerHTML = step.message ? `<p><b>FinanceFlow on offer #${step.offer} · ${step.status}</b><span></span></p>` : ''
    if (step.message) $('.reply span').textContent = step.message
    for (const b of document.querySelectorAll('[data-act]')) b.onclick = () => act(b.dataset.act)
    for (const b of $('.nudges').children) b.disabled = full || b.dataset.act === 'a' && step.offers.length === MAX_OFFERS
    for (const b of document.querySelectorAll('[data-step]')) {
      b.ariaPressed = String(+b.dataset.step === chosen)
      b.classList.toggle('later', +b.dataset.step > chosen)
    }
    $('.offer-note').textContent = full ? 'That’s '+MAX_STEPS+' steps. Tap an earlier one to go on from there.'
      : chosen < run.steps.length - 1 ? 'You’re at '+clock(step.at)+'. Your next tap replaces what came after.' : 'Tap a step to go back to it.'
    if (held) (document.querySelector(`[data-act="${held}"]:not(:disabled)`) ?? $('.offer-steps [aria-pressed=true]')).focus({ preventScroll:true })
  }
  function choose(value) {
    answer = value
    for (const b of $('.next-answer .choice').children) b.ariaPressed = String(b.value === answer)
  }
  function change(next, index) {
    past.push({ settings, chosen })
    settings = next
    update(index)
  }
  function act(name) {
    const step = name[0] === 'y' && answer !== 'r' ? name+answer : name
    change({ ...settings, steps:[...settings.steps.slice(0, chosen), step] })
  }
  for (const b of $('.next-answer .choice').children) b.onclick = () => choose(b.value)
  for (const b of $('#confirm-stage .examples').children) b.onclick = () => { choose('r'); change(readOffers(EXAMPLES[b.textContent])) }
  for (const b of $('#offers-opening').children) b.onclick = () => { if (+b.value !== settings.opening) change({ ...settings, opening:+b.value }, chosen) }
  $('#offers-clear').onclick = () => {
    change({ ...settings, steps:[] })
    $('.offer-steps button').focus({ preventScroll:true })
  }
  $('#offers-undo').onclick = () => {
    const last = past.pop()
    settings = last.settings
    update(last.chosen)
    if ($('#offers-undo').disabled) $('.offer-steps [aria-pressed=true]').focus({ preventScroll:true })
  }
  $('#share').disabled = false
  $('#share').onclick = $('#share-offers').onclick = () => share(false, run.path)
  $('#offers-test').onclick = () => download(run)
  choose(answer)
  update()
}
