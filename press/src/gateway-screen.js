import './gateway.css'
import { how, more, notToday } from './how.js'
import { OPENING, dollars } from './tape.js'
import { APPS, END, EXAMPLES, LAST, MAX_OTHERS, MAX_TAPS, PRICE, SAYS, TIMEOUT, bands, clock, explain, frameAt, headline, idle, paid, readGateway, summary, timedOut } from './gateway.js'
import { gatewayJunit } from './gateway-export.js'
import source from '../engine/target/source.json' with { type: 'json' }
import limits from '../engine/target/gateway.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const blob = (path, from, to) => 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+'/backend/api-gateway/src/main/'+path+'#L'+from+'-L'+to
const breakerSource = blob('resources/application.yml', limits.breakerStart, limits.breakerEnd)
const fallbackSource = blob('java/com/financeflow/gateway/controller/FallbackController.java', limits.fallbackStart, limits.fallbackEnd)
const appSource = 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+'/frontend/src/services/unansweredTransactions.ts#L'+limits.appStart+'-L'+limits.appEnd
const icons = { phone:'M7 2H17V22H7ZM11 19H13', gate:'M3 12H8M16 12H21M8 12L15 6M8 12V12.1M16 12V12.1', bank:'M3 9L12 3L21 9ZM5 9V18M10 9V18M14 9V18M19 9V18M3 21H21' }
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`
const doing = { closed:'Sending', open:'Shut', testing:'Testing' }
const notes = { Q:'What FinanceFlow’s app does today.', A:'Every tap sends the payment again. FinanceFlow’s first fix, from December 25, 2026, reused the key after an error.',
  _:'Every tap sends the payment again. FinanceFlow’s app had no retry key before December 25, 2026.' }
// What Jo's phone shows. Before today's app, a copy got the same success as a payment.
const phoneSays = { ready:['Ready'], waiting:['Waiting'], checking:['Checking'], silent:['No answer','bad'], made:['Paid'], cancelled:['Not paid'], paid:['Paid'], error:['Error','bad'] }
const said = (run, call) => run.settings.key !== 'Q' ? (call.status === 'ok' ? 'Paid' : 'Error')
  : call.status !== 'ok' ? 'No answer' : call.receipt.status === 'cancelled' ? 'Not paid' : 'Paid'
const did = call => call.auto ? 'App asks' : call.asks ? 'Check now' : 'Pay'
const x = t => t / END * 100

// Time runs right. Each call drops from the phone through the gateway to the bank, waits there
// while the Cafe's account is locked, and comes back up. Heights are percentages.
// Neighbors sit at different heights so none hides another.
const GATE = 42, UNDER = 50
const reply = call => call.number * 4.5 - 2, badge = tap => tap.number % 2 ? 23 : 28
function diagram(run, chosen) {
  const lines = [], marks = [], asks = run.settings.key === 'Q', heard = new Map()
  const line = (kind, d, tap) => lines.push(`<path class="${kind}${tap === chosen ? ' chosen' : ''}" d="${d}"/>`)
  const mark = (kind, t, y, text, tap) => marks.push(`<b class="${kind}${tap === chosen ? ' chosen' : ''}" style="left:${x(t)}%;top:${y}%">${text}</b>`)
  for (let i = 0; i < run.settings.others; i++) line('other', `M0 ${GATE}L.7 ${90 + i * 2}H${Math.max(.7, run.free)}`)
  for (const [i, call] of run.calls.entries()) {
    const { number, status, settled, auto } = call, REPLY = reply(call) + (auto ? 9 : 0)
    // The app asks by itself from where the missing answer left it.
    const from = auto ? heard.get(call.payment) : { x:call.at, y:badge(call) }, at = from.x
    const lane = 62 + (asks ? i % 4 + 1 : number) * 6
    let back
    if (status === 'refused') {
      line('bad', `M${at} ${from.y}L${at + .3} ${GATE - 7}L${at + .6} ${REPLY}`, call)
      back = at + .6
    } else {
      const leaves = Math.max(at + .7, settled)
      line('sent', `M${at} ${from.y}L${at + .35} ${GATE}L${at + .7} ${lane}H${leaves}`, call)
      if (status === 'late') {
        back = call.replied + .3
        line('bad', `M${call.replied} ${GATE - 7}L${back} ${REPLY}`, call)
        line('unheard', `M${leaves} ${lane}L${leaves + .35} ${UNDER}`, call)
      } else {
        back = leaves + .7
        line('good', `M${leaves} ${lane}L${leaves + .35} ${GATE}L${back} ${REPLY}`, call)
      }
      const [kind, text] = { paid:['coin','$'], cancelled:['void','–'] }[call.receipt.status] ?? ['copy','=']
      mark(kind, leaves, lane, text, call)
    }
    heard.set(call, { x:back, y:REPLY })
    if (!auto) mark('tap', at, badge(call), number, call)
    // The app asks the moment an answer goes missing. One mark covers both when the question fails too.
    if (!auto || back - at > 1) mark(status !== 'ok' ? 'no' : call.receipt.status === 'cancelled' ? 'void' : 'yes', back, REPLY, status !== 'ok' ? '✕' : call.receipt.status === 'cancelled' ? '–' : '✓', call)
  }
  for (const tap of run.taps) if (tap.idle) mark('tap idle', tap.at, badge(tap), tap.number, tap)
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
  // The phone shows whatever happened last.
  const now = run.shows.filter(show => show.at <= t), last = now.at(-1), same = now.filter(show => show.at === last.at && show.state === last.state)
  const show = same.find(({ call }) => chosen && call === chosen) ?? last
  const [word, kind] = phoneSays[show.state]
  const phone = [word, show.state === 'ready' ? 'No taps yet' : 'Tap '+show.number+(['waiting','checking'].includes(show.state) ? ' since ' : ' at ')+clock(show.at)]
  const failed = seen.filter(ok => !ok).length
  return {
    phone, gate:[doing[breaker], breaker === 'testing' ? left+' call'+(left === 1 ? '' : 's')+' left' : seen.length ? failed+'/'+seen.length+' timed out' : 'No answers yet'],
    bank:[dollars(checking), t < run.free ? 'Cafe locked' : 'Cafe open'], breaker, seen, size, error:kind === 'bad'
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
  let settings = readGateway(code), run, events, chosen, now
  $('#gateway-stage').innerHTML = `
    <section>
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
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Gateway settings">
        <div class="ticket-header"><h2>Try another</h2><button id="gateway-reset">Reset</button></div>
        <div class="examples" role="group" aria-label="Examples">${Object.keys(EXAMPLES).map(name => `<button>${name}</button>`).join('')}</div>
        <p class="not-today" hidden></p>
        ${more(`<p class="gateway-result" aria-hidden="true"></p>
        <div class="field"><div class="line"><label for="gateway-lock">Cafe’s account locked for</label><output for="gateway-lock"></output></div>
          <input class="range" id="gateway-lock" type="range" min="0" max="${LAST - 1}"></div>
        <div class="field"><div class="line"><label for="gateway-others">Others paying at 0:00</label><output for="gateway-others"></output></div>
          <input class="range" id="gateway-others" type="range" min="0" max="${MAX_OTHERS}"></div>
        <ol class="taps" aria-label="Jo’s taps"></ol>
        <div class="buttons"><button id="gateway-remove">− Last tap</button><button id="gateway-add">+ Tap again</button></div>
        <div class="gateway-key"><p id="gateway-key-label">When no answer comes, the app…</p>
          <div role="group" aria-labelledby="gateway-key-label" aria-describedby="gateway-key-note" class="keys choice" id="gateway-key">${Object.entries(APPS).map(([value, text]) => `<button value="${value}">${text}</button>`).join('')}</div></div>
        <p id="gateway-key-note" aria-live="polite"></p>`)}
        ${how(`<p>Jo has ${dollars(OPENING)} in Checking and pays the Cafe ${dollars(PRICE)}. Something slow holds the Cafe’s account, so payments wait.
        The gateway gives each one ${TIMEOUT} seconds, then answers with an error. When it has ${limits.minimum} answers and half or more timed out, it shuts for ${limits.wait} seconds. Other customers count too. Then it tests the bank with ${limits.trial} calls, and each timeout makes room for one more.</p>
          <p>FinanceFlow’s app sends a payment once. If no answer comes back, it asks the bank what happened. Asking can’t move money.
        The bank returns the receipt, or cancels the payment for good. If the question gets no answer either, Jo reads “${SAYS.silent}” Jo can’t start another payment until the bank answers.</p>`, `<a href="${breakerSource}" target="_blank" rel="noopener">Gateway limits</a>
          <a href="${fallbackSource}" target="_blank" rel="noopener">Error reply</a>
          <a href="${appSource}" target="_blank" rel="noopener">App code</a>
          <a href="${java}" target="_blank" rel="noopener">Java transfer</a>
          <button id="gateway-test">Save JUnit test</button>`)}
      </section>
    </div>`

  const time = $('#gateway-time'), list = $('.taps')
  function update() {
    run = timedOut(settings)
    chosen = undefined
    history.replaceState(null, '', '#'+run.path)
    $('#gateway-title').innerHTML = headline(run).replace(/\d[^.]+\./g, '<span>$&</span>')
    $('.gateway-result').textContent = headline(run)
    const asks = settings.key === 'Q'
    // Every call in order, and the taps that couldn't send one.
    events = [...run.calls, ...run.taps.filter(tap => tap.idle)].sort((a, b) => a.at - b.at)
    const reached = call => !call.sent ? 'Never sent' : { paid:'Paid '+dollars(PRICE), repeat:(call.asks ? 'Found #' : 'Copy of #')+call.receipt.ref, cancelled:'Cancelled' }[call.receipt.status]
    $('.gateway-board').classList.toggle('asks', asks)
    $('.gateway-board tbody').innerHTML = events.map((call, i) => `<tr>
        <th scope="row"><button data-tap="${i}"><b aria-hidden="true" ${call.auto ? 'class="auto"' : ''}>${call.auto ? '↻' : call.number}</b><span class="sr">${call.auto ? 'The app asks' : 'Tap '+call.number} at </span><span class="when">${clock(call.at)}${asks && !call.auto ? `<small>${call.idle ? 'Nothing' : did(call)}</small>` : asks ? '<small aria-hidden="true">App asks</small>' : ''}</span></button></th>
        ${call.idle ? `<td>${call.idle === 'made' ? 'Paid' : 'Waiting'}</td><td data-kind="never">Nothing sent</td>` : `<td data-kind="${call.status !== 'ok' ? 'no' : call.receipt.status === 'cancelled' ? 'never' : 'yes'}">${said(run, call)} <span>${clock(call.replied)}</span></td>
        <td data-kind="${!call.sent ? 'never' : paid(call) ? 'yes' : 'copy'}">${reached(call)}${call.sent ? ` <span>${clock(call.settled)}</span>` : ''}</td>`}</tr>`).join('')
    // The button is there for the keyboard. The whole row takes a tap.
    ;[...$('.gateway-board tbody').rows].forEach((row, i) => { row.onclick = () => follow(events[i]) })
    for (const [id, value, text] of [['lock', settings.lock, run.free+' s'], ['others', settings.others, settings.others]]) {
      const input = $('#gateway-'+id)
      input.value = value
      input.style.setProperty('--used', value / input.max * 100+'%')
      input.setAttribute('aria-valuetext', id === 'lock' ? run.free+' seconds' : value+' customer'+(value === 1 ? '' : 's'))
      $(`output[for=gateway-${id}]`).textContent = text
    }
    for (const b of $('#gateway-key').children) b.ariaPressed = String(b.value === settings.key)
    $('#gateway-key-note').textContent = notes[settings.key]
    $('#gateway-key-note').hidden = !asks
    notToday('gateway', !asks && notes[settings.key])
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
    $('#gateway-reason').textContent = !chosen ? summary(run) : chosen.idle ? idle(chosen) : explain(run, chosen)
    $('.trace').innerHTML = diagram(run, chosen)
    for (const b of document.querySelectorAll('[data-tap]')) b.ariaPressed = String(events[+b.dataset.tap] === chosen)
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
  // Choosing a call again goes back to the whole run.
  function follow(call) {
    chosen = chosen === call ? undefined : call
    if (chosen) now = call.replied ?? call.at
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
    // Today's app opens on the moment the money moves and the phone still has no answer.
    // The older apps open on the first error, when nobody can tell yet.
    const { calls } = timedOut(settings), silent = calls.find(call => call.status !== 'ok')
    const late = settings.key === 'Q' && calls.find(call => call.status === 'late' && paid(call))
    now = (late ? late.settled : silent?.replied) ?? 0
    rows()
    update()
  }
  time.oninput = () => seek(+time.value)
  $('#gateway-lock').oninput = e => { settings.lock = +e.target.value; update() }
  $('#gateway-others').oninput = e => { settings.others = +e.target.value; update() }
  for (const b of $('#gateway-key').children) b.onclick = () => { settings.key = b.value; update() }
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
  $('#share').onclick = () => share(false, run.path)
  $('#gateway-test').onclick = () => download(run)
  load(code)
}
