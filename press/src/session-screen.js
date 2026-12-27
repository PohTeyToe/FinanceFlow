import './session.css'
import { dollars } from './tape.js'
import { ACTIONS, DEVICES, EXAMPLES, LAST, MAX_STEPS, PRICE, clock, explain, headline, kicked, notable, readSession, trackSession } from './session.js'
import { sessionJunit } from './session-export.js'
import source from '../engine/target/source.json' with { type: 'json' }
import auth from '../engine/target/auth.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const blob = (path, from, to) => 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+'/'+path+'#L'+from+'-L'+to
const refreshSource = blob(auth.service, auth.refreshStart, auth.refreshEnd)
const clientSource = blob(auth.client, auth.clientStart, auth.clientEnd)
const names = { L:'Laptop', P:'Phone' }
const at = slot => (slot / LAST * 100)+'%'
const icon = { L:'M4 5H20V16H4ZM1 19H23', P:'M7 2H17V22H7ZM11 19H13' }
const picture = device => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon[device]}"/></svg>`

const results = {
  in:step => 'Token #'+step.kept, ok:step => step.paid ? 'Paid '+dollars(PRICE) : 'Loaded',
  swapped:step => step.paid ? 'Paid '+dollars(PRICE) : 'Token #'+step.calls[0].token,
  lost:step => step.act === 'p' ? step.today ? 'Not paid' : 'No answer' : step.act !== 'r' ? 'Signed out' : step.today ? 'Can’t verify' : 'Sign-in page',
  overlap:() => 'Signed out', refused:step => step.act === 'p' && step.today ? 'Not paid' : 'Signed out',
  out:() => 'Signed out', idle:step => step.act === 'p' ? 'Not sent' : step.held?.shut === 'unsure' ? 'Can’t verify' : 'Sign-in page'
}

// Both devices and the one token auth-service still honors, right after a step.
function holders(step) {
  const card = device => {
    const held = step.devices[device], dead = held && held.token !== step.kept
    const live = held && step.at < held.until
    return `<section class="holder${dead ? ' dead' : ''}${held ? '' : ' empty'}${step.device === device ? ' acting' : ''}" aria-label="${names[device]} at ${clock(step.at)}">
        <h3>${picture(device)}${names[device]}</h3>
        <p class="token">${held ? '#'+held.token : '–'}</p>
        <p>${held?.shut === 'unsure' ? 'Can’t verify Jo' : !held || held.shut ? 'Sign-in page' : (live ? 'Works until ' : 'Ran out ')+clock(held.until)}</p>
        ${dead ? '<strong>Dead token</strong>' : ''}
      </section>`
  }
  return card('L')+`<section class="holder keeper" aria-label="auth-service at ${clock(step.at)}">
      <h3>auth-service</h3><p class="token">${step.kept ? '#'+step.kept : 'None'}</p><p>One per person</p></section>`+card('P')
}

// How long each access token works, and every step where it happened.
function lanes({ steps }, chosen) {
  const lane = device => {
    const bands = []
    steps.forEach((step, i) => {
      if (step.device !== device) return
      const now = step.devices[device], band = bands.at(-1)
      if (band && band.open && (!now || now.token !== band.token)) { band.end = Math.min(band.end, step.at); band.open = false }
      if (now && now.token !== band?.token) bands.push({ token:now.token, start:step.at, end:Math.min(now.until, LAST), open:true })
    })
    return `<div class="lane"><span class="lane-name">${picture(device)}</span><div class="rail">
      ${bands.map(b => `<i class="band" style="left:${at(b.start)};width:${at(b.end - b.start)}"></i>`).join('')}
      ${steps.map((s, i) => s.device !== device ? '' :
        `<b class="mark ${s.status}${i === chosen ? ' chosen' : ''}" style="left:${at(s.at)}">${['lost','refused','overlap'].includes(s.status) ? '✕' : s.paid ? '$' : s.status === 'out' ? '–' : s.status === 'idle' ? '·' : '✓'}</b>`).join('')}
    </div></div>`
  }
  const hours = Array.from({ length:LAST / 4 + 1 }, (_, h) => `<span style="left:${at(h * 4)}">${clock(h * 4)}</span>`).join('')
  return lane('L')+lane('P')+`<div class="lane hours"><span class="lane-name"></span><div class="rail">${hours}</div></div>`
}

function download(run) {
  const link = document.createElement('a')
  link.download = 'PressSessionPostgresTest.java'
  link.href = URL.createObjectURL(new Blob([sessionJunit([run], source.revision)], { type:'text/plain;charset=utf-8' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

export function renderSession(code, { share, java }) {
  let settings = readSession(code), run, chosen
  $('#session-stage').innerHTML = `
    <section>
      <div class="eyebrow">Signed out · One refresh token</div>
      <h1 id="session-title" aria-live="polite"></h1>
      <p id="session-reason" aria-live="polite"></p>
      <div class="session-board">
        <div class="holders"></div>
        <div class="session-lanes" aria-hidden="true"></div>
        <table aria-label="Steps in time order. Choose one to see who holds which token.">
          <thead><tr><th>Time</th><th>Step</th><th>Result</th><th>Checking</th></tr></thead>
          <tbody></tbody>
        </table>
      </div>
      <p class="session-start">Jo signs in on the laptop at ${clock(0)}. An access token works for ${auth.accessMinutes} minutes.
        After that the app trades its refresh token for a new pair, and the old one is gone. Tap a step to see who holds what.</p>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Session steps">
        <div class="ticket-header"><h2>Write the steps</h2><button id="session-reset">Reset</button></div>
        <div class="examples" role="group" aria-label="Examples">${Object.keys(EXAMPLES).map(name => `<button>${name}</button>`).join('')}</div>
        <ol class="session-steps"></ol>
        <div class="buttons"><button id="session-remove">− Last</button><button id="session-add">+ Step</button></div>
        <div class="field"><p id="overlap-label">FinanceFlow’s app</p>
          <div role="group" aria-labelledby="overlap-label" class="keys choice" id="session-share">
            <button value="1">Today</button><button value="0">Before</button></div>
          <p class="overlap-note"></p></div>
        <button id="share-session" class="primary">Share this run <span>↗</span></button>
        <div class="buttons"><a href="${refreshSource}" target="_blank" rel="noopener">Java refresh ↗</a>
          <a href="${clientSource}" target="_blank" rel="noopener">App code ↗</a>
          <a href="${java}" target="_blank" rel="noopener">Java transfer ↗</a>
          <button id="session-test">Save JUnit test ↓</button></div>
        <div class="paper-note">Fictional accounts · Local replay</div>
      </section>
    </div>`

  const list = $('.session-steps')
  // Repaint the results. The step rows stay in place, so focus does too.
  function update(index) {
    run = trackSession(settings)
    chosen = index ?? notable(run)
    history.replaceState(null, '', '#'+run.path)
    $('#session-title').innerHTML = headline(run).replace(/[^.]+\./g, '<span>$&</span>')
    $('.session-board tbody').innerHTML = run.steps.map((s, i) => `<tr class="${kicked(s) ? 'kicked' : ''}">
        <td>${clock(s.at)}</td><th scope="row"><button data-step="${i}">${picture(s.device)}<span><span class="sr">${names[s.device]} </span>${ACTIONS[s.act]}</span></button></th>
        <td data-kind="${kicked(s) ? 'kicked' : s.paid ? 'paid' : s.status}">${results[s.status](s)}</td><td>${dollars(s.checking)}</td></tr>`).join('')
    for (const b of document.querySelectorAll('[data-step]')) b.onclick = () => choose(+b.dataset.step)
    $('#session-remove').disabled = settings.steps.length === 1
    $('#session-add').disabled = settings.steps.length === MAX_STEPS || settings.steps.at(-1).at === LAST
    for (const b of $('#session-share').children) b.ariaPressed = String((b.value === '1') === settings.share)
    $('.overlap-note').textContent = settings.share ? 'Requests share one refresh, and sending a payment never signs Jo out.'
      : 'Each request sent its own refresh, and any refused one signed Jo out.'
    for (const b of $('#session-stage .examples').children) b.ariaPressed = String('session/'+EXAMPLES[b.textContent] === run.path)
    settings.steps.forEach((step, i) => {
      const row = list.children[i], next = settings.steps[i + 1]?.at ?? LAST + 1, result = run.steps[i + 1]
      row.querySelector('output').textContent = clock(step.at)
      const [earlier, later] = row.querySelectorAll('[data-move]')
      earlier.disabled = step.at - 1 <= (settings.steps[i - 1]?.at ?? 0)
      later.disabled = step.at + 1 >= next
      for (const b of row.querySelectorAll('[data-device]')) b.ariaPressed = String(b.dataset.device === step.device)
      const lose = row.querySelector('.lose')
      // Only a refresh that worked has a reply worth losing.
      const answered = result.refreshed && result.status !== 'refused'
      lose.disabled = !answered
      lose.ariaPressed = String(step.lost && answered)
      lose.textContent = !answered ? (result.refreshed ? 'Refused' : 'No refresh') : step.lost ? 'Reply lost' : 'Lose reply'
    })
    paint()
  }
  function paint() {
    $('#session-reason').textContent = explain(run, chosen)
    $('.holders').innerHTML = holders(run.steps[chosen])
    $('.session-lanes').innerHTML = lanes(run, chosen)
    for (const b of document.querySelectorAll('[data-step]')) b.ariaPressed = String(+b.dataset.step === chosen)
  }
  function choose(index) { chosen = index; paint() }

  function rows() {
    list.innerHTML = settings.steps.map((step, i) => `<li aria-label="Step ${i + 2}">
        <div class="when"><button data-move="-1" aria-label="Step ${i + 2} earlier">−</button><output></output>
          <button data-move="1" aria-label="Step ${i + 2} later">+</button></div>
        <div class="keys" role="group" aria-label="Device for step ${i + 2}">${Object.keys(DEVICES).map(d =>
          `<button data-device="${d}" aria-label="${names[d]}" title="${names[d]}">${picture(d)}</button>`).join('')}</div>
        <select aria-label="Action for step ${i + 2}">${Object.entries(ACTIONS).map(([act, text]) =>
          `<option value="${act}"${act === step.act ? ' selected' : ''}>${text}</option>`).join('')}</select>
        <button class="lose" aria-label="Lose the refresh reply in step ${i + 2}"></button>
      </li>`).join('')
    ;[...list.children].forEach((row, i) => {
      const step = settings.steps[i]
      for (const b of row.querySelectorAll('[data-move]')) b.onclick = () => {
        step.at += +b.dataset.move
        update(i + 1)
        // Keep focus on the control while it can still move.
        if (b.disabled) row.querySelector(`[data-move="${-b.dataset.move}"]`).focus()
      }
      for (const b of row.querySelectorAll('[data-device]')) b.onclick = () => { step.device = b.dataset.device; update(i + 1) }
      row.querySelector('select').onchange = e => { step.act = e.target.value; update(i + 1) }
      row.querySelector('.lose').onclick = () => { step.lost = !step.lost; update(i + 1) }
    })
  }
  function load(next) { settings = readSession(next); rows(); update() }
  for (const b of $('#session-stage .examples').children) b.onclick = () => load(EXAMPLES[b.textContent])
  for (const b of $('#session-share').children) b.onclick = () => { settings.share = b.value === '1'; update() }
  $('#session-reset').onclick = () => load()
  $('#session-add').onclick = () => {
    const last = settings.steps.at(-1)
    settings.steps.push({ device:last.device, at:Math.min(last.at + 2, LAST), act:'p', lost:false })
    rows()
    update(settings.steps.length)
    list.lastElementChild.querySelector('select').focus()
  }
  $('#session-remove').onclick = () => {
    settings.steps.pop()
    rows()
    update()
    if ($('#session-remove').disabled) $('#session-add').focus()
  }
  $('#share').disabled = false
  $('#share').onclick = $('#share-session').onclick = () => share(false, run.path)
  $('#session-test').onclick = () => download(run)
  rows()
  update()
}
