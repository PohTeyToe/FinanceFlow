import './power.css'
import { OPENING, dollars, parseAmount } from './tape.js'
import { EXAMPLES, MAX_CUTS, label, powerCuts, readPower, story } from './power.js'
import { powerJunit } from './power-export.js'
import source from '../engine/target/source.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const still = matchMedia('(prefers-reduced-motion: reduce)')
const PACE = 850
const plug = `<svg viewBox="0 0 44 56" aria-hidden="true"><path class="wire" d="M22 0v12"/><path class="body" d="M8 12h28v14c0 8-6 13-14 13S8 34 8 26Z"/><path class="pins" d="M15 39v13M29 39v13"/></svg>`
const bolt = '<svg viewBox="0 0 12 18" aria-hidden="true"><path d="M7 0 0 10h5l-1 8 8-11H7Z"/></svg>'

function download(run) {
  const link = document.createElement('a')
  link.download = 'PressPowerPostgresTest.java'
  link.href = URL.createObjectURL(new Blob([powerJunit([run], source.revision)], { type:'text/plain;charset=utf-8' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

// Returns a function that stops the live run when the visitor leaves.
export function renderPower(code, { share, java }) {
  let settings = readPower(code), run, chosen = 0, live = null, timer
  const group = (id, text, options) => `<div class="field"><p id="${id}-label">${text}</p>
      <div role="group" aria-labelledby="${id}-label" class="keys choice" id="${id}">${Object.entries(options).map(([value, name]) => `<button value="${value}">${name}</button>`).join('')}</div></div>`
  $('#power-stage').innerHTML = `
    <section>
      <div class="eyebrow"><span id="power-count"></span></div>
      <h1 id="power-title"></h1>
      <p id="power-reason"></p>
      <p class="power-how"></p>
      <p class="power-say" aria-live="polite"></p>
      <div class="power-board">
        <div class="power-tries" role="group" aria-label="Jo’s tries"></div>
        <div class="power-page">
          <div class="cord" aria-hidden="true"><i class="hot"></i><i class="dead"></i><span class="plug">${plug}</span></div>
          <ol></ol>
        </div>
        <div class="power-actions"><button id="power-live"></button><button id="power-next">Jo tries again →</button></div>
        <div class="power-totals" role="group" aria-label="What the bank has after this try">
          <p>Jo <b></b></p><p>Cafe <b></b></p><p class="sum">Together <b></b></p></div>
      </div>
      <p class="power-start">Jo starts at ${dollars(OPENING)} and the Cafe at $0. When the power comes back, the bank has only what it saved.</p>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Settings">
        <div class="ticket-header"><h2>Change the bank</h2></div>
        <div class="examples" role="group" aria-label="Examples">${Object.keys(EXAMPLES).map(name => `<button>${name}</button>`).join('')}</div>
        ${group('power-save', 'The bank saves…', { t:'All together', e:'Line by line' })}
        <p class="power-rule"></p>
        ${group('power-key', 'Each try uses…', { A:'Same key', _:'No key' })}
        <p class="power-rule">A retry key tells the bank that it’s the same payment again.</p>
        <div class="line field"><label for="power-amount">Jo pays the Cafe</label>
          <span class="money">$<input id="power-amount" inputmode="decimal" autocomplete="off" aria-describedby="power-error"></span></div>
        <p id="power-error" class="error" hidden>Enter $0.01 to ${dollars(OPENING)} with up to two decimals.</p>
        <button id="share-power" class="primary">Share this run <span>↗</span></button>
        <div class="buttons"><a href="${java}" target="_blank" rel="noopener">Java transfer ↗</a>
          <button id="power-test">Save JUnit test ↓</button></div>
        <div class="paper-note">Fictional accounts · Local replay</div>
      </section>
    </div>`
  const amount = $('#power-amount'), page = $('.power-page'), list = $('.power-page ol')
  amount.value = dollars(settings.amount).slice(1)

  function update(index = chosen) {
    const invalid = settings.amount === null
    amount.setAttribute('aria-invalid', String(invalid))
    $('#power-error').hidden = !invalid
    // With a bad amount the board shows the last valid run and takes no taps.
    $('#share').disabled = $('#share-power').disabled = $('#power-test').disabled = $('.power-board').inert = invalid
    if (!invalid) {
      run = powerCuts(settings)
      settings.cuts = run.settings.cuts
      history.replaceState(null, '', '#'+run.path)
      chosen = Math.max(0, Math.min(index, run.tries.length - 1))
    }
    for (const b of $('#power-stage .examples').children) b.ariaPressed = String(!invalid && 'power/'+EXAMPLES[b.textContent] === run.path)
    for (const b of $('#power-save').children) b.ariaPressed = String((b.value === 't') === settings.together)
    for (const b of $('#power-key').children) b.ariaPressed = String(b.value === settings.key)
    $('#power-stage .power-rule').textContent = settings.together ? 'FinanceFlow works this way. Nothing counts until the save.'
      : 'FinanceFlow never does this. It’s what could go wrong without one save for everything.'
    paint()
  }

  const write = (element, text) => { if (element.textContent !== text) element.textContent = text }
  function paint() {
    const t = run.tries[chosen], held = list.contains(document.activeElement) ? document.activeElement.dataset.line : null
    const invalid = settings.amount === null, shownAs = run.settings, told = story(run, t)
    const title = invalid ? 'Check the amount.' : live ? 'Power’s on.' : told.title
    const reason = invalid ? 'Showing the last valid run.' : live ? 'Pull the plug whenever you like.' : told.reason
    const most = !live && t.cut === null && run.settings.cuts.length === MAX_CUTS
    write($('#power-count'), 'Power cut · Try '+t.number+' of '+(live ? t.number : run.tries.length))
    write($('#power-title'), title)
    write($('#power-reason'), reason)
    write($('.power-how'), live ? 'This is slowed down. A real payment takes milliseconds.'
      : most ? 'Three power cuts is the most. Go back to an earlier try to change it.'
      : 'Tap a line to cut the power after it, or the last line to keep it on.')
    $('.power-board').classList.toggle('is-live', !!live)
    $('.power-tries').innerHTML = (live ? run.tries.slice(0, chosen + 1) : run.tries).map((other, i) => `<button data-try="${i}" aria-pressed="${i === chosen}" ${live ? 'disabled' : ''}>
      <b>Try ${other.number}</b> <span>${live && i === chosen ? 'Running' : other.cut === null ? 'Answered' : bolt+'Cut off'}</span></button>`).join('')
    for (const b of $('.power-tries').children) b.onclick = () => {
      chosen = +b.dataset.try
      paint()
      $('.power-tries').children[chosen].focus({ preventScroll:true })
    }
    // While it runs live, show the try as if nothing will go wrong.
    const shown = live ?? t, last = live ? live.at : t.cut ?? t.lines.length - 1
    list.innerHTML = shown.lines.map((line, i) => {
      const [text, value] = label(line, shown, shownAs)
      const state = live ? (i > live.at ? 'waiting' : line.write && shownAs.together && !shown.lines.some((l, n) => l.id === 'save' && n <= live.at) ? 'pencil' : 'done') : line.state
      const word = { lost:'Lost', never:'Never happened', pencil:'Not saved yet' }[state] ?? (line.write ? 'Saved' : '')
      const end = line.id === 'reply'
      return `<li class="${line.id}" data-state="${state}"><button data-line="${i}" ${live || most ? 'disabled' : ''}
        aria-label="${state === 'waiting' ? 'Line '+(i + 1)+', not written yet' : (live ? '' : end ? 'Keep the power on. ' : 'Cut the power after: ')+text+(value ? ', '+value : '')+(word ? '. '+word : '')}" ${!live && i === last ? 'aria-current="step"' : ''}>
        <span class="what">${text}</span><span class="value">${value}</span><span class="fate">${word}</span></button></li>`
    }).join('')
    page.style.setProperty('--at', last)
    // Room for the longest try, so nothing below moves when a retry is shorter.
    page.style.setProperty('--room', Math.max(...run.tries.map(other => other.lines.length)))
    page.classList.toggle('is-cut', !live && t.cut !== null)
    for (const b of list.querySelectorAll('button')) b.onclick = () => cut(+b.dataset.line)
    if (held) (list.querySelector(`[data-line="${Math.min(held, shown.lines.length - 1)}"]:not(:disabled)`) ?? $('.power-tries [aria-pressed=true]')).focus({ preventScroll:true })
    $('#power-live').textContent = live ? 'Pull the plug!' : 'Run it live'
    $('#power-live').disabled = most
    $('#power-next').hidden = !!live || t.cut === null
    const money = live ? { ...shown.before } : t.after, saving = shown.lines.findIndex(line => line.id === 'save')
    if (live && (saving < 0 || live.at >= saving)) for (const line of shown.lines.slice(0, live.at + 1)) if (line.id in money) money[line.id] = line.cents
    const tiles = $('.power-totals').querySelectorAll('b')
    tiles[0].textContent = dollars(money.jo)
    tiles[1].textContent = dollars(money.cafe)
    tiles[2].textContent = dollars(money.jo + money.cafe)
    $('.power-totals').classList.toggle('is-short', money.jo + money.cafe !== OPENING)
    // One message for screen readers: each line as it's written, or how the try ended.
    const now = live && list.children[live.at].firstElementChild.ariaLabel
    write($('.power-say'), invalid ? title+' '+reason : live ? (live.at ? '' : reason+' ')+now
      : title+' '+reason+' Jo has '+dollars(money.jo)+', the Cafe has '+dollars(money.cafe)+'.')
  }

  // Cut the power after a line of this try, or keep it on by choosing the last line.
  function cut(line) {
    const kept = settings.cuts.slice(0, chosen)
    settings.cuts = line >= run.tries[chosen].lines.length - 1 ? kept : [...kept, line, ...settings.cuts.slice(chosen + 1)]
    update()
  }

  // The words above the board get shorter during a live run. Keep their room, so the button stays put.
  const above = ['#power-title', '#power-reason', '.power-how'].map($)
  function stop() {
    clearTimeout(timer)
    live = null
    for (const words of above) words.style.minHeight = ''
  }
  function start() {
    const clean = powerCuts({ ...settings, cuts:settings.cuts.slice(0, chosen) }).tries[chosen]
    for (const words of above) words.style.minHeight = words.getBoundingClientRect().height+'px'
    live = { ...clean, at:0, began:performance.now() }
    const step = () => {
      if (!$('#power-stage') || $('#power-stage').hidden) return stop()
      if (++live.at === live.lines.length - 1) return finish()
      paint()
      timer = setTimeout(step, PACE)
    }
    paint()
    timer = setTimeout(step, PACE)
  }
  // Later tries belonged to the old run, so they go.
  function finish() {
    const line = live.at
    stop()
    settings.cuts = settings.cuts.slice(0, chosen)
    cut(line)
  }
  $('#power-live').onclick = event => {
    if (!live) return start()
    if (event.detail > 1 || performance.now() - live.began < 400) return // the second half of a double click
    finish()
    if (still.matches) return
    $('.power-board').classList.remove('blackout')
    void $('.power-board').offsetWidth
    $('.power-board').classList.add('blackout')
  }
  $('.power-board').onanimationend = event => { if (event.animationName === 'blackout') $('.power-board').classList.remove('blackout') }
  $('#power-next').onclick = () => {
    chosen++
    paint()
    $('.power-tries').children[chosen].focus({ preventScroll:true })
  }

  // Drag the plug to a line. It keeps its distance from the finger.
  const handle = $('.plug'), foot = row => row.getBoundingClientRect().bottom
  const current = () => run.tries[chosen].cut ?? run.tries[chosen].lines.length - 1
  let grip = 0
  handle.onpointerdown = event => {
    if (live) return
    event.preventDefault()
    grip = event.clientY - foot(list.children[current()])
    handle.setPointerCapture(event.pointerId)
  }
  handle.onpointermove = event => {
    if (live || !handle.hasPointerCapture(event.pointerId)) return
    const away = [...list.children].map(row => Math.abs(foot(row) - (event.clientY - grip)))
    const line = away.indexOf(Math.min(...away))
    if (line === current() || list.querySelector(`[data-line="${line}"]`).disabled) return
    cut(line)
  }

  function change(next, index) {
    stop()
    settings = { ...settings, ...next }
    update(index)
  }
  for (const b of $('#power-stage .examples').children) b.onclick = () => {
    change(readPower(EXAMPLES[b.textContent]), 0)
    amount.value = dollars(settings.amount).slice(1)
    update()
  }
  for (const b of $('#power-save').children) b.onclick = () => change({ together:b.value === 't' })
  for (const b of $('#power-key').children) b.onclick = () => change({ key:b.value })
  amount.oninput = () => {
    const cents = parseAmount(amount.value)
    change({ amount:cents !== null && cents <= OPENING ? cents : null })
  }
  $('#share').onclick = $('#share-power').onclick = () => { change({}); share(false, run.path) }
  $('#power-test').onclick = () => { change({}); download(run) }
  update(0)
  return stop
}
