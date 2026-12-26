import './gateway.css'
import { OPENING, dollars } from './tape.js'
import { END, EXAMPLES, LAST, MAX_OTHERS, MAX_TAPS, PRICE, SHOWN, TIMEOUT, bands, clock, explain, frameAt, headline, paid, readGateway, summary, timedOut } from './gateway.js'
import { gatewayJunit } from './gateway-export.js'
import source from '../engine/target/source.json' with { type: 'json' }
import limits from '../engine/target/gateway.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const blob = (path, from, to) => 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+'/backend/api-gateway/src/main/'+path+'#L'+from+'-L'+to
const breakerSource = blob('resources/application.yml', limits.breakerStart, limits.breakerEnd)
const fallbackSource = blob('java/com/financeflow/gateway/controller/FallbackController.java', limits.fallbackStart, limits.fallbackEnd)
const icons = { phone:'M7 2H17V22H7ZM11 19H13', gate:'M3 12H8M16 12H21M8 12L15 6M8 12V12.1M16 12V12.1', bank:'M3 9L12 3L21 9ZM5 9V18M10 9V18M14 9V18M19 9V18M3 21H21' }
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`
const doing = { closed:'Sending', open:'Shut', testing:'Testing' }
// The app gets the same success for a copy, so it says the same thing.
const said = tap => tap.status === 'ok' ? 'Paid' : 'Error'
const x = t => t / END * 100

// Time runs right. Each tap drops from the phone through the gateway to the bank, waits there
// while the Cafe's account is locked, and comes back up. Heights are percentages.
// Neighbors sit at different heights so none hides another.
const GATE = 42, UNDER = 50
const reply = tap => tap.number * 4.5 - 2, badge = tap => tap.number % 2 ? 23 : 28
function diagram(run, chosen) {
  const lines = [], marks = []
  const line = (kind, d, tap) => lines.push(`<path class="${kind}${tap === chosen ? ' chosen' : ''}" d="${d}"/>`)
  const mark = (kind, t, y, text, tap) => marks.push(`<b class="${kind}${tap === chosen ? ' chosen' : ''}" style="left:${x(t)}%;top:${y}%">${text}</b>`)
  for (let i = 0; i < run.settings.others; i++) line('other', `M0 ${GATE}L.7 ${90 + i * 2}H${Math.max(.7, run.free)}`)
  for (const tap of run.taps) {
    const { at, number, status, settled, replied } = tap, lane = 62 + number * 6, REPLY = reply(tap), TAP = badge(tap)
    if (status === 'refused') line('bad', `M${at} ${TAP}L${at + .3} ${GATE - 7}L${at + .6} ${REPLY}`, tap)
    else {
      const leaves = Math.max(at + .7, settled)
      line('sent', `M${at} ${TAP}L${at + .35} ${GATE}L${at + .7} ${lane}H${leaves}`, tap)
      if (status === 'late') {
        line('bad', `M${replied} ${GATE - 7}L${replied + .3} ${REPLY}`, tap)
        line('unheard', `M${leaves} ${lane}L${leaves + .35} ${UNDER}`, tap)
      } else line('good', `M${leaves} ${lane}L${leaves + .35} ${GATE}L${leaves + .7} ${REPLY}`, tap)
      mark(paid(tap) ? 'coin' : 'copy', leaves, lane, paid(tap) ? '$' : '=', tap)
    }
    mark('tap', at, TAP, number, tap)
    mark(status === 'ok' ? 'yes' : 'no', status === 'ok' ? Math.max(at + .7, settled) + .7 : replied + (status === 'late' ? .3 : .6), REPLY, status === 'ok' ? '✓' : '✕', tap)
  }
  return `<div class="zones">${icon('phone')}${icon('gate')}${icon('bank')}</div>
    <div class="plot">
      <i class="locked" style="width:${x(run.free)}%"><span>Cafe locked</span>${run.settings.others && run.free > 4 ? `<em>${run.settings.others} other${run.settings.others > 1 ? 's' : ''}</em>` : ''}</i>
      ${bands(run).map(b => `<i class="gate ${b.state}" style="left:${x(b.from)}%;width:${x(b.to - b.from)}%"><span>${doing[b.state]}</span></i>`).join('')}
      <svg viewBox="0 0 ${END} 100" preserveAspectRatio="none">${lines.join('')}</svg>
      ${marks.join('')}<i class="playhead"><span></span></i>
    </div>`
}

// What each side knows at one moment.
function moment(run, t, chosen) {
  const { breaker, seen, size, left, checking } = frameAt(run, t)
  const answered = run.taps.filter(tap => tap.replied <= t).sort((a, b) => b.replied - a.replied || (b === chosen) - (a === chosen) || b.number - a.number)[0]
  const sent = run.taps.filter(tap => tap.at <= t).at(-1)
  // The phone shows whatever happened last. A reply beats a tap in the same second.
  const waiting = sent && sent.replied > t && !(answered?.replied >= sent.at)
  const phone = !sent ? ['Ready','No taps yet'] : waiting ? ['Waiting','Tap '+sent.number+' since '+clock(sent.at)]
    : [said(answered), 'Tap '+answered.number+' at '+clock(answered.replied)]
  const failed = seen.filter(ok => !ok).length
  return {
    phone, gate:[doing[breaker], breaker === 'testing' ? left+' call'+(left === 1 ? '' : 's')+' left' : seen.length ? failed+'/'+seen.length+' timed out' : 'No answers yet'],
    bank:[dollars(checking), t < run.free ? 'Cafe locked' : 'Cafe open'], breaker, seen, size, error:!waiting && answered && answered.status !== 'ok'
  }
}

function download(run) {
  const link = document.createElement('a')
  link.download = 'PressGatewayPostgresTest.java'
  link.href = URL.createObjectURL(new Blob([gatewayJunit([run], source.revision)], { type:'text/plain;charset=utf-8' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

export function renderGateway(code, { share, java }) {
  let settings = readGateway(code), run, chosen, now
  $('#gateway-stage').innerHTML = `
    <section>
      <div class="eyebrow">Timed out · ${TIMEOUT} seconds at the gateway</div>
      <h1 id="gateway-title" aria-live="polite"></h1>
      <p id="gateway-reason" aria-live="polite"></p>
      <div class="gateway-board">
        <div class="trace" aria-hidden="true"></div>
        <div class="scrub"><input class="range" id="gateway-time" type="range" min="0" max="${END}" step=".5" aria-label="Time"></div>
        <div class="moment"></div>
        <table aria-label="Every tap. Choose one to follow it.">
          <thead><tr><th>Tap</th><th>Jo’s app</th><th>The bank</th></tr></thead><tbody></tbody>
        </table>
      </div>
      <p class="gateway-start">Jo has ${dollars(OPENING)} in Checking and pays the Cafe ${dollars(PRICE)} a tap. Something slow holds the Cafe’s account, so payments wait.
        The gateway gives each one ${TIMEOUT} seconds, then answers with an error. When it has ${limits.minimum} answers and half or more timed out, it shuts for ${limits.wait} seconds. Other customers count too. Then it tests the bank with ${limits.trial} payments, and each timeout makes room for one more.</p>
      <p class="gateway-start">Whichever error comes back, FinanceFlow’s app tells Jo “${SHOWN}” It sends the same retry key while the form stays the same.
        Before December 25, 2026 it said “Transfer failed. Please try again.” and sent no key.</p>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Gateway settings">
        <div class="ticket-header"><h2>Set the delay</h2><button id="gateway-reset">Reset</button></div>
        <p class="gateway-result" aria-hidden="true"></p>
        <div class="examples" role="group" aria-label="Examples">${Object.keys(EXAMPLES).map(name => `<button>${name}</button>`).join('')}</div>
        <div class="field"><div class="line"><label for="gateway-lock">Cafe’s account locked for</label><output for="gateway-lock"></output></div>
          <input class="range" id="gateway-lock" type="range" min="0" max="${LAST - 1}"></div>
        <div class="field"><div class="line"><label for="gateway-others">Others paying at 0:00</label><output for="gateway-others"></output></div>
          <input class="range" id="gateway-others" type="range" min="0" max="${MAX_OTHERS}"></div>
        <ol class="taps" aria-label="Jo’s taps"></ol>
        <div class="buttons"><button id="gateway-remove">− Last tap</button><button id="gateway-add">+ Tap again</button></div>
        <div class="line gateway-key"><label for="gateway-key">Same retry key on every tap</label>
          <button class="switch" role="switch" id="gateway-key" aria-label="Same retry key on every tap" aria-describedby="gateway-key-note"></button></div>
        <p id="gateway-key-note"></p>
        <button id="share-gateway" class="primary">Share this run <span>↗</span></button>
        <div class="buttons"><a href="${breakerSource}" target="_blank" rel="noopener">Gateway limits ↗</a>
          <a href="${fallbackSource}" target="_blank" rel="noopener">Error reply ↗</a>
          <a href="${java}" target="_blank" rel="noopener">Java transfer ↗</a>
          <button id="gateway-test">Save JUnit test ↓</button></div>
        <div class="paper-note">Fictional accounts · Local replay</div>
      </section>
    </div>`

  const time = $('#gateway-time'), list = $('.taps')
  function update() {
    run = timedOut(settings)
    chosen = undefined
    history.replaceState(null, '', '#'+run.path)
    $('#gateway-title').innerHTML = headline(run).replace(/\d[^.]+\./g, '<span>$&</span>')
    $('.gateway-result').textContent = headline(run)
    $('.gateway-board tbody').innerHTML = run.taps.map((tap, i) => `<tr>
        <th scope="row"><button data-tap="${i}"><b aria-hidden="true">${tap.number}</b><span class="sr">Tap ${tap.number} at </span>${clock(tap.at)}</button></th>
        <td data-kind="${tap.status === 'ok' ? 'yes' : 'no'}">${said(tap)} <span>${clock(tap.replied)}</span></td>
        <td data-kind="${!tap.sent ? 'never' : paid(tap) ? 'yes' : 'copy'}">${!tap.sent ? 'Never sent' : (paid(tap) ? 'Paid '+dollars(PRICE) : 'Copy of #'+tap.receipt.ref)+` <span>${clock(tap.settled)}</span>`}</td></tr>`).join('')
    // The button is there for the keyboard. The whole row takes a tap.
    ;[...$('.gateway-board tbody').rows].forEach((row, i) => { row.onclick = () => follow(run.taps[i]) })
    for (const [id, value, text] of [['lock', settings.lock, run.free+' s'], ['others', settings.others, settings.others]]) {
      const input = $('#gateway-'+id)
      input.value = value
      input.style.setProperty('--used', value / input.max * 100+'%')
      input.setAttribute('aria-valuetext', id === 'lock' ? run.free+' seconds' : value+' customer'+(value === 1 ? '' : 's'))
      $(`output[for=gateway-${id}]`).textContent = text
    }
    $('#gateway-key').setAttribute('aria-checked', String(settings.key === 'A'))
    $('#gateway-key-note').textContent = settings.key === 'A' ? 'What FinanceFlow’s app does today after an error.' : 'How FinanceFlow’s app worked before December 25, 2026.'
    $('#gateway-remove').disabled = settings.taps.length === 1
    $('#gateway-add').disabled = settings.taps.length === MAX_TAPS || settings.taps.at(-1) === LAST
    for (const b of $('#gateway-stage .examples').children) b.ariaPressed = String('gateway/'+EXAMPLES[b.textContent] === run.path)
    settings.taps.forEach((at, i) => {
      const row = list.children[i], [earlier, later] = row.querySelectorAll('[data-move]')
      row.querySelector('output').textContent = clock(at)
      earlier.disabled = at - 1 < (i ? settings.taps[i - 1] + 1 : 0)
      later.disabled = at + 1 > (settings.taps[i + 1] ?? LAST + 1) - 1
    })
    paint()
  }
  function paint() {
    $('#gateway-reason').textContent = chosen ? explain(run, chosen) : summary(run)
    $('.trace').innerHTML = diagram(run, chosen)
    for (const b of document.querySelectorAll('[data-tap]')) b.ariaPressed = String(run.taps[+b.dataset.tap] === chosen)
    seek(now)
  }
  function seek(t) {
    now = t
    const { phone, gate, bank, breaker, seen, size, error } = moment(run, t, chosen)
    time.value = t
    time.style.setProperty('--used', x(t)+'%')
    time.setAttribute('aria-valuetext', `${clock(t)}. Jo’s phone: ${phone.join(', ')}. Gateway: ${gate.join(', ')}. Checking: ${bank.join(', ')}.`)
    $('.playhead').style.left = x(t)+'%'
    $('.playhead span').textContent = clock(t)
    const card = (name, title, [big, small], kind, extra = '') => `<section class="${kind}" aria-label="${title} at ${clock(t)}"><h3>${icon(name)}${title}</h3><p class="big">${big}</p><p>${small}</p>${extra}</section>`
    $('.moment').innerHTML = card('phone', 'Jo’s phone', phone, error ? 'bad' : '')
      +card('gate', 'Gateway', gate, breaker, `<div class="pips" aria-hidden="true">${Array.from({ length:size }, (_, i) => `<i class="${seen[i] === undefined ? '' : seen[i] ? 'yes' : 'no'}"></i>`).join('')}</div>`)
      +card('bank', 'Checking', bank, '')
  }
  // Choosing a tap again goes back to the whole run.
  function follow(tap) {
    chosen = chosen === tap ? undefined : tap
    if (chosen) now = tap.replied
    paint()
  }
  function rows() {
    list.innerHTML = settings.taps.map((_, i) => `<li><span>Tap ${i + 1}</span>
        <button data-move="-1" aria-label="Tap ${i + 1} earlier">−</button><output></output><button data-move="1" aria-label="Tap ${i + 1} later">+</button></li>`).join('')
    ;[...list.children].forEach((row, i) => {
      for (const b of row.querySelectorAll('[data-move]')) b.onclick = () => {
        settings.taps[i] += +b.dataset.move
        update()
        // Keep focus on the control while it can still move.
        if (b.disabled) row.querySelector(`[data-move="${-b.dataset.move}"]`).focus()
      }
    })
  }
  function load(next) {
    settings = readGateway(next)
    // Open on the first error, when nobody can tell yet.
    now = timedOut(settings).taps.find(tap => tap.status !== 'ok')?.replied ?? 0
    rows()
    update()
  }
  time.oninput = () => seek(+time.value)
  $('#gateway-lock').oninput = e => { settings.lock = +e.target.value; update() }
  $('#gateway-others').oninput = e => { settings.others = +e.target.value; update() }
  $('#gateway-key').onclick = () => { settings.key = settings.key === 'A' ? '_' : 'A'; update() }
  for (const b of $('#gateway-stage .examples').children) b.onclick = () => load(EXAMPLES[b.textContent])
  $('#gateway-reset').onclick = () => load()
  $('#gateway-add').onclick = () => {
    settings.taps.push(Math.min(settings.taps.at(-1) + 3, LAST))
    rows()
    update()
    if ($('#gateway-add').disabled) $('#gateway-remove').focus()
  }
  $('#gateway-remove').onclick = () => {
    settings.taps.pop()
    rows()
    update()
    if ($('#gateway-remove').disabled) $('#gateway-add').focus()
  }
  $('#share').disabled = false
  $('#share').onclick = $('#share-gateway').onclick = () => share(false, run.path)
  $('#gateway-test').onclick = () => download(run)
  load(code)
}
