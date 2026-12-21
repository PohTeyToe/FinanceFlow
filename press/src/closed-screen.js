import './closed.css'
import { dollars, parseAmount, OPENING } from './tape.js'
import { STEPS, closedLabels, closeAccount, explain, readClosed } from './closed.js'
import source from '../engine/target/source.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const closeSource = 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+
  '/backend/account-service/src/main/java/com/financeflow/account/service/AccountService.java#L'+source.closeStart+'-L'+source.closeEnd
const keys = { A:'Key A', B:'Key B', _:'No key' }

function name(event) {
  if (event.actor === 'Jo') return 'Jo · '+(event.try === 1 ? 'pays' : 'retries')
  return event.close ? 'Sam closes' : 'Sam → Savings'
}

function ledger({ events }) {
  return events.map(event => `
    <tr class="${event.actor === 'Sam' ? 'sam' : ''}">
      <th scope="row">${name(event)}</th>
      <td data-kind="${event.status}">${closedLabels[event.status]}${event.ref ? ' #'+event.ref : ''}</td>
      <td>${dollars(event.wallet)}</td><td>${dollars(event.till)}</td>
    </tr>`).join('')
}

export function renderClosed(code, { share, saveTest, java }) {
  const settings = readClosed(code)
  let run
  const field = (id,label) => `<div class="line field"><label for="c-${id}">${label}</label>
    <span class="money">$<input id="c-${id}" inputmode="decimal" autocomplete="off"
      aria-describedby="closed-error" value="${dollars(settings[id]).slice(1)}"></span></div>`
  const group = (id,label,options) => `<div class="field">
      <p id="${id}-label">${label}</p>
      <div role="group" aria-labelledby="${id}-label" class="keys choice" id="${id}">
        ${Object.entries(options).map(([value,text]) => `<button value="${value}">${text}</button>`).join('')}
      </div>
    </div>`
  $('#closed-stage').innerHTML = `
    <section>
      <div class="eyebrow">Closed account · One retry</div>
      <div aria-live="polite" aria-atomic="true">
        <h1 id="closed-paid"></h1>
        <p id="closed-reason"></p>
      </div>
      <div class="closed-board">
        <p class="retry-reply">Jo’s retry gets <strong></strong></p>
        <div class="closed-balances">
          <div>Jo <strong></strong></div>
          <div id="sam-checking">Sam’s Checking <strong></strong><span class="stamp" hidden>Closed</span></div>
          <div>Sam’s Savings <strong></strong></div>
        </div>
        <table aria-label="Balances after each request">
          <thead><tr><th>Request</th><th>Result</th><th>Jo</th><th>Checking</th></tr></thead>
          <tbody></tbody>
        </table>
      </div>
      <p class="closed-start">Jo starts at ${dollars(OPENING)}. Sam starts at $0. Jo’s reply to the first try is lost.</p>
      <a class="next-experiment" href="#pages">Can Jo check the statement before retrying? →</a>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Retry settings">
        <div class="ticket-header"><h2>Change the retry</h2><button id="closed-reset">Reset</button></div>
        ${group('closed-when','Jo retries…',{ 0:'Before move', 1:'Before close', 2:'After close' })}
        ${group('closed-key','The retry uses…',keys)}
        ${field('amount','Jo → Sam · each try')}
        ${field('move','Sam → Savings · once')}
        <p id="closed-error" class="error" hidden>Enter $0.01 to $999.99 with up to two decimals.</p>
        <button id="share-closed" class="primary">Share this run <span>↗</span></button>
        <div class="buttons"><a href="${java}" target="_blank" rel="noopener">Java transfer ↗</a>
          <a href="${closeSource}" target="_blank" rel="noopener">Java close ↗</a>
          <button id="closed-test">Save JUnit test ↓</button></div>
        <div class="paper-note">Fictional accounts · Local replay</div>
      </section>
    </div>`

  const when = [...$('#closed-when').children]
  const choices = [...$('#closed-key').children]
  for (const [i,b] of when.entries()) b.ariaLabel = STEPS[i]
  function update() {
    for (const b of when) b.ariaPressed = String(+b.value === settings.after)
    for (const b of choices) b.ariaPressed = String(b.value === settings.key)
    const invalid = settings.amount === null || settings.move === null
    $('#closed-error').hidden = !invalid
    $('#share').disabled = $('#share-closed').disabled = $('#closed-test').disabled = invalid
    if (invalid) {
      $('#closed-paid').textContent = 'Check the amount.'
      $('#closed-reason').textContent = 'Showing the last valid run.'
      return
    }
    run = closeAccount(settings)
    history.replaceState(null,'','#'+run.path)
    $('#closed-paid').textContent = 'Jo paid '+dollars(run.total)+'.'
    $('#closed-reason').textContent = explain(run,settings)
    const reply = $('.retry-reply strong')
    reply.textContent = closedLabels[run.retry.status]+(run.retry.ref ? ' #'+run.retry.ref : '')
    reply.dataset.kind = run.retry.status
    const last = run.events.at(-1)
    const tiles = $('.closed-balances').querySelectorAll('strong')
    tiles[0].textContent = dollars(last.wallet)
    tiles[1].textContent = dollars(last.till)
    tiles[2].textContent = dollars(last.savings)
    $('#sam-checking').classList.toggle('is-closed', run.closed)
    $('#sam-checking .stamp').hidden = !run.closed
    $('.closed-board tbody').innerHTML = ledger(run)
  }
  for (const b of when) b.onclick = () => { settings.after = +b.value; update() }
  for (const b of choices) b.onclick = () => { settings.key = b.value; update() }
  for (const id of ['amount','move']) {
    const input = $('#c-'+id)
    input.oninput = () => {
      settings[id] = parseAmount(input.value)
      input.setAttribute('aria-invalid', String(settings[id] === null))
      update()
    }
  }
  $('#closed-reset').onclick = () => {
    Object.assign(settings, readClosed())
    for (const id of ['amount','move']) {
      $('#c-'+id).value = dollars(settings[id]).slice(1)
      $('#c-'+id).removeAttribute('aria-invalid')
    }
    update()
  }
  $('#share').onclick = $('#share-closed').onclick = () => share(false,run.path)
  $('#closed-test').onclick = () => saveTest(run)
  update()
}
