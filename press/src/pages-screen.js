import './pages.css'
import { dollars, parseAmount, labels, OPENING } from './tape.js'
import { HISTORY, SIZES, WHEN, explain, headline, readPages, readStatement } from './pages.js'
import source from '../engine/target/source.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const listSource = 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+
  '/backend/transaction-service/src/main/java/com/financeflow/transaction/service/TransactionService.java#L'+source.listStart+'-L'+source.listEnd
const keys = { A:'Key A', B:'Key B', _:'No key' }
const times = ['Not at all','Once','Twice']
const entry = row => '#'+row.ref+' '+row.note+' '+dollars(row.amount)

function card(page) {
  const items = page.rows.map(row => `
    <li class="${row.note === 'Cafe' ? 'cafe' : ''}${page.again.includes(row.ref) ? ' again' : ''}">
      <span>#${row.ref}</span> ${row.note} <b>${dollars(row.amount)}</b>${page.again.includes(row.ref) ? '<em>Again</em>' : ''}
    </li>`).join('')
  return `<h3>Page ${page.page + 1} <span>· ${page.total} total</span></h3>
    ${items ? '<ol>'+items+'</ol>' : '<p class="empty">No rows</p>'}`
}

function timeline({ steps }) {
  let balance = OPENING - HISTORY.reduce((sum, [, cents]) => sum + cents, 0)
  return steps.map(step => {
    if (step.read !== undefined) {
      const { page, rows, total } = step.page
      return `<tr class="read"><th scope="row">Jo reads page ${page + 1}</th>
        <td>${rows.length ? '#'+rows[0].ref+(rows.length > 1 ? '–#'+rows.at(-1).ref : '') : 'Empty'} of ${total}</td><td>${dollars(balance)}</td></tr>`
    }
    balance = step.wallet
    return `<tr><th scope="row">Jo ${step.try === 1 ? 'pays' : 'retries'} · ${keys[step.key]}</th>
      <td data-kind="${step.status}">${labels[step.status]}${step.ref ? ' #'+step.ref : ''}</td><td>${dollars(step.wallet)}</td></tr>`
  }).join('')
}

export function renderPages(code, { share, saveTest, java }) {
  const settings = readPages(code)
  let run
  const group = (id,label,options,names = []) => `<div class="field">
      <p id="${id}-label">${label}</p>
      <div role="group" aria-labelledby="${id}-label" class="keys choice" id="${id}">
        ${Object.entries(options).map(([value,text],i) => `<button value="${value}"${names[i] ? ` aria-label="${names[i]}"` : ''}>${text}</button>`).join('')}
      </div>
    </div>`
  $('#pages-stage').innerHTML = `
    <section>
      <div class="eyebrow">Statement pages · One retry</div>
      <div aria-live="polite" aria-atomic="true">
        <h1 id="pages-paid"></h1>
        <p id="pages-reason"></p>
      </div>
      <div class="pages-board">
        <p class="pages-verdict">The pages show the Cafe <strong></strong></p>
        <div class="statement-pages">
          <section class="statement-page" id="page-1" aria-label="Page 1"></section>
          <section class="statement-page" id="page-2" aria-label="Page 2"></section>
        </div>
        <p class="missed" hidden></p>
        <table aria-label="Requests and page reads in order">
          <thead><tr><th>Step</th><th>Result</th><th>Checking</th></tr></thead>
          <tbody></tbody>
        </table>
      </div>
      <p class="pages-start">Checking starts at ${dollars(OPENING)} and pays ${HISTORY.map(([note,cents]) => note+' '+dollars(cents)).join(', ')}.
        Jo tries to pay the Cafe with key A and gets no reply.</p>
      <a class="next-experiment" href="#cache">Can Jo check the Dashboard instead? →</a>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Statement settings">
        <div class="ticket-header"><h2>Change the retry</h2><button id="pages-reset">Reset</button></div>
        ${group('pages-when','Jo retries…',Object.fromEntries(WHEN.map((text,i) => [i,text.replace(/ (\S+ ?\d?)$/,' <span>$1</span>')])))}
        ${group('pages-key','The retry uses…',keys)}
        ${group('pages-size','Rows per page',Object.fromEntries(SIZES.map(n => [n,String(n)])),SIZES.map(n => n+' rows per page'))}
        <div class="line field"><label for="p-amount">Jo → Cafe · each try</label>
          <span class="money">$<input id="p-amount" inputmode="decimal" autocomplete="off"
            aria-describedby="pages-error" value="${dollars(settings.amount).slice(1)}"></span></div>
        <p id="pages-error" class="error" hidden>Enter $0.01 to $999.99 with up to two decimals.</p>
        <button id="share-pages" class="primary">Share this run <span>↗</span></button>
        <div class="buttons"><a href="${java}" target="_blank" rel="noopener">Java transfer ↗</a>
          <a href="${listSource}" target="_blank" rel="noopener">Java history ↗</a>
          <button id="pages-test">Save JUnit test ↓</button></div>
        <div class="paper-note">Fictional accounts · Local replay</div>
      </section>
    </div>`

  const groups = { after:[...$('#pages-when').children], key:[...$('#pages-key').children], size:[...$('#pages-size').children] }
  const value = (name, button) => name === 'key' ? button.value : +button.value
  function update() {
    for (const [name, buttons] of Object.entries(groups)) {
      for (const b of buttons) b.ariaPressed = String(value(name,b) === settings[name])
    }
    const invalid = settings.amount === null
    $('#pages-error').hidden = !invalid
    $('#share').disabled = $('#share-pages').disabled = $('#pages-test').disabled = invalid
    if (invalid) {
      $('#pages-paid').textContent = 'Check the amount.'
      $('#pages-reason').textContent = 'Showing the last valid run.'
      return
    }
    run = readStatement(settings)
    history.replaceState(null,'','#'+run.path)
    $('#pages-paid').textContent = headline(run)
    $('#pages-reason').textContent = explain(run,settings)
    const verdict = $('.pages-verdict strong')
    verdict.textContent = times[run.seen]
    verdict.dataset.kind = run.seen === run.paid ? 'match' : 'differs'
    $('#page-1').innerHTML = card(run.pages[0])
    $('#page-2').innerHTML = card(run.pages[1])
    $('.missed').hidden = !run.missed.length
    $('.missed').textContent = 'On neither page: '+run.missed.map(entry).join(', ')
    $('.pages-board tbody').innerHTML = timeline(run)
  }
  for (const [name, buttons] of Object.entries(groups)) {
    for (const b of buttons) b.onclick = () => { settings[name] = value(name,b); update() }
  }
  const input = $('#p-amount')
  input.oninput = () => {
    settings.amount = parseAmount(input.value)
    input.setAttribute('aria-invalid', String(settings.amount === null))
    update()
  }
  $('#pages-reset').onclick = () => {
    Object.assign(settings, readPages())
    input.value = dollars(settings.amount).slice(1)
    input.removeAttribute('aria-invalid')
    update()
  }
  $('#share').onclick = $('#share-pages').onclick = () => share(false,run.path)
  $('#pages-test').onclick = () => saveTest(run)
  update()
}
