import './cache.css'
import { dollars, parseAmount, labels, OPENING } from './tape.js'
import { LAST, NAMES, STEPS, cachedTotal, clock, explain, headline, move, readCache } from './cache.js'
import { cacheJunit } from './export.js'
import source from '../engine/target/source.json' with { type: 'json' }
import cache from '../engine/target/cache.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const blob = path => 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+'/backend/analytics-service/src/main/java/com/financeflow/analytics/'+path
const summarySource = blob('service/AnalyticsService.java#L'+cache.serviceStart+'-L'+cache.serviceEnd)
const configSource = blob('config/RedisConfig.java#L'+cache.configStart+'-L'+cache.configEnd)
const keys = { A:'Key A', B:'Key B', _:'No key' }
const results = { ...labels, skipped:'Not sent' }
const at = slot => (slot / LAST * 100)+'%'

function card(look) {
  const behind = look.shown.total !== look.live.total
  return `<section class="dash-card${behind ? ' behind' : ''}" aria-label="${NAMES[look.name]} at ${clock(look.at)}">
      <h3>${clock(look.at)} <span>${NAMES[look.name]}</span></h3>
      <p class="dash-total"><span><i>Total </i>Balance</span><b>${dollars(look.shown.total)}</b></p>
      <p><span><i>Total </i>Expenses</span><b>${dollars(look.shown.spending)}</b></p>
      <p class="dash-live"><span>Checking</span><b>${dollars(look.live.total)}</b></p>
      <em>${look.hit ? 'Saved '+clock(look.written) : 'New entry'}</em>${behind ? '<strong>Behind</strong>' : ''}
    </section>`
}

function track({ steps, entries }) {
  const ticks = Array.from({ length:LAST / 2 + 1 }, (_, m) => `<span style="left:${at(m * 2)}">${m}</span>`).join('')
  // A band cut short by the end of the timeline has no room for its label.
  const bands = entries.map(e => `<div class="band" style="left:${at(e.written)};width:calc(${at(e.end - e.written)})">
      ${e.end - e.written >= 3 ? `<span>${dollars(e.value.total)}</span>` : ''}</div>`).join('')
  const mark = s => `<span class="mark ${s.read ? 'look' : s.status}" style="left:${at(s.at)}">${
    s.read ? s.name.slice(-1) : s.name === 'pay' ? 'P<i>ay</i>' : 'R<i>etry</i>'}</span>`
  return `<div class="lane marks">${steps.filter(s => s.read).map(mark).join('')}</div>
    <div class="lane bands">${bands}</div>
    <div class="lane marks pays">${steps.filter(s => !s.read).map(mark).join('')}</div><div class="lane ticks">${ticks}</div>`
}

function ledger({ steps }) {
  return steps.map(s => {
    if (s.read) return `<tr class="read"><td>${clock(s.at)}</td><th scope="row">${NAMES[s.name]}</th>
      <td>${s.hit ? 'Saved' : 'New'} ${dollars(s.shown.total)}</td><td>${dollars(s.live.total)}</td></tr>`
    const name = s.name === 'pay' ? 'Jo pays · Key A' : 'Jo retries · '+keys[s.key ?? '_']
    return `<tr><td>${clock(s.at)}</td><th scope="row">${s.status === 'skipped' ? 'Jo retries' : name}</th>
      <td data-kind="${s.status}">${results[s.status]}${s.ref ? ' #'+s.ref : ''}</td><td>${dollars(s.checking)}</td></tr>`
  }).join('')
}

function download(run) {
  const link = document.createElement('a')
  link.download = 'PressCachePostgresTest.java'
  link.href = URL.createObjectURL(new Blob([cacheJunit([run], source.revision, cache.ttlMinutes)], { type:'text/plain;charset=utf-8' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

export function renderCache(code, { share, java }) {
  const settings = readCache(code)
  let run
  const group = (id,label,options) => `<div class="field">
      <p id="${id}-label">${label}</p>
      <div role="group" aria-labelledby="${id}-label" class="keys choice" id="${id}">
        ${Object.entries(options).map(([value,text]) => `<button value="${value}">${text}</button>`).join('')}
      </div>
    </div>`
  const minutes = cache.ttlMinutes+' minute'+(cache.ttlMinutes === 1 ? '' : 's')
  $('#cache-stage').innerHTML = `
    <section>
      <div class="eyebrow">Cached total · Before Dec 25, 2026</div>
      <div aria-live="polite" aria-atomic="true">
        <h1 id="cache-paid"></h1>
        <p id="cache-reason"></p>
      </div>
      <div class="cache-board">
        <p class="cache-verdict">Dashboards behind Checking <strong></strong></p>
        <div class="dash-cards"></div>
        <div class="cache-track" aria-hidden="true"></div>
        <table aria-label="Steps in time order">
          <thead><tr><th>Time</th><th>Step</th><th>Result</th><th>Checking</th></tr></thead>
          <tbody></tbody>
        </table>
      </div>
      <p class="cache-start">Before December 25, 2026, FinanceFlow’s Dashboard took Total Balance from a saved summary. Jo has ${dollars(OPENING)} in Checking and pays the Cafe with key A. The reply is lost.
        Each look reloads the Dashboard. Its totals come from a summary Redis keeps for ${minutes}. The Checking line is live.</p>
      <p class="cache-start">Today a reload adds up Total Balance from the live accounts. This month’s expenses still come from the saved summary.
        If a reply goes missing, the Transfer page asks the bank about that key. Asking never pays. A new form gets a new key and pays again.</p>
      <a class="next-experiment" href="#session">Can a lost reply sign Jo out too? →</a>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Timeline settings">
        <div class="ticket-header"><h2>Move the steps</h2><button id="cache-reset">Reset</button></div>
        <div class="cache-steps">${STEPS.map((name,i) => `<div class="line cache-step" data-step="${name}">
            <span id="step-${i}">${NAMES[name]}</span>
            <button data-move="-1">−</button>
            <output aria-labelledby="step-${i}"></output>
            <button data-move="1">+</button>
          </div>`).join('')}</div>
        ${group('cache-check','Jo retries…',{ 1:'If it looks unpaid', 0:'Always' })}
        ${group('cache-key','The retry uses…',keys)}
        <div class="line field"><label for="k-amount">Jo → Cafe · each try</label>
          <span class="money">$<input id="k-amount" inputmode="decimal" autocomplete="off"
            aria-describedby="cache-error" value="${dollars(settings.amount).slice(1)}"></span></div>
        <p id="cache-error" class="error" hidden>Enter $0.01 to $999.99 with up to two decimals.</p>
        <button id="share-cache" class="primary">Share this run <span>↗</span></button>
        <div class="buttons"><a href="${java}" target="_blank" rel="noopener">Java transfer ↗</a>
          <a href="${summarySource}" target="_blank" rel="noopener">Java summary ↗</a>
          <a href="${configSource}" target="_blank" rel="noopener">Redis TTL ↗</a>
          <button id="cache-test">Save JUnit test ↓</button></div>
        <div class="paper-note">Fictional accounts · Local replay</div>
      </section>
    </div>`

  const groups = { check:[...$('#cache-check').children], key:[...$('#cache-key').children] }
  const value = (name, button) => name === 'check' ? button.value === '1' : button.value
  const rows = [...document.querySelectorAll('.cache-step')]
  function update() {
    for (const [name, buttons] of Object.entries(groups)) {
      for (const b of buttons) b.ariaPressed = String(value(name,b) === settings[name])
    }
    rows.forEach((row, i) => {
      row.querySelector('output').textContent = clock(settings.times[i])
      // Name the time the step lands on. Taken slots are skipped.
      for (const b of row.querySelectorAll('button')) {
        const next = move(settings.times, i, +b.dataset.move)
        b.disabled = !next
        b.setAttribute('aria-label', NAMES[STEPS[i]]+(b.dataset.move === '1' ? ' later' : ' earlier')+(next ? ', to '+clock(next[i]) : ''))
      }
    })
    const invalid = settings.amount === null
    $('#cache-error').hidden = !invalid
    $('#share').disabled = $('#share-cache').disabled = $('#cache-test').disabled = invalid
    if (invalid) {
      $('#cache-paid').textContent = 'Check the amount.'
      $('#cache-reason').textContent = 'Showing the last valid run.'
      return
    }
    run = cachedTotal(settings)
    history.replaceState(null,'','#'+run.path)
    $('#cache-paid').textContent = headline(run)
    $('#cache-reason').textContent = explain(run)
    const verdict = $('.cache-verdict strong')
    verdict.textContent = run.stale.length+' of '+run.looks.length
    verdict.dataset.kind = run.stale.length ? 'differs' : 'match'
    $('.dash-cards').innerHTML = run.looks.map(card).join('')
    $('.cache-track').innerHTML = track(run)
    $('.cache-board tbody').innerHTML = ledger(run)
  }
  for (const [name, buttons] of Object.entries(groups)) {
    for (const b of buttons) b.onclick = () => { settings[name] = value(name,b); update() }
  }
  rows.forEach((row, i) => {
    for (const b of row.querySelectorAll('button')) b.onclick = () => {
      const next = move(settings.times, i, +b.dataset.move)
      if (!next) return
      settings.times = next
      update()
      // Keep focus on the control while it can still move.
      if (b.disabled) row.querySelector(`[data-move="${-b.dataset.move}"]`).focus()
    }
  })
  const input = $('#k-amount')
  input.oninput = () => {
    settings.amount = parseAmount(input.value)
    input.setAttribute('aria-invalid', String(settings.amount === null))
    update()
  }
  $('#cache-reset').onclick = () => {
    Object.assign(settings, readCache())
    input.value = dollars(settings.amount).slice(1)
    input.removeAttribute('aria-invalid')
    update()
  }
  $('#share').onclick = $('#share-cache').onclick = () => share(false,run.path)
  $('#cache-test').onclick = () => download(run)
  update()
}
