import './months.css'
import { dollars } from './tape.js'
import { CITIES, DECEMBER, EXAMPLES, JANUARY, LAST, MIDNIGHT, MONTHS, NAMES, RETRIES, SERVERS, STEPS, cityOf, date, explain, headline, listed, meaning, offsetOf, place, readMonths, stepsOf, time, trackMonths, withRetry } from './months.js'
import { monthsJunit } from './months-export.js'
import source from '../engine/target/source.json' with { type: 'json' }
import facts from '../engine/target/months.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const blob = (path, from, to = from) => 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+'/'+path+'#L'+from+'-L'+to
const at = slot => (slot / LAST * 100)+'%'
const cash = cents => '$'+(cents / 100).toFixed(2)
// Browsers may still report a zone by its older name.
const renamed = {
  'Asia/Calcutta':'Asia/Kolkata', 'Asia/Katmandu':'Asia/Kathmandu', 'Asia/Rangoon':'Asia/Yangon', 'Asia/Saigon':'Asia/Ho_Chi_Minh',
  'Europe/Kiev':'Europe/Kyiv', 'America/Buenos_Aires':'America/Argentina/Buenos_Aires', 'America/Godthab':'America/Nuuk',
  'Africa/Asmera':'Africa/Asmara', 'Atlantic/Faeroe':'Atlantic/Faroe'
}
const own = () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return renamed[zone] ?? zone
}

// Each row cuts December off at its own midnight. A payment's line crosses all three.
function calendar(run) {
  const { flip, events, look, settings } = run
  // Two markers too close to sit side by side share the row, one above the other.
  const near = events.length === 2 && events[1].slot - events[0].slot < 12
  const row = (name, cut, side) => {
    const [from, to] = [Math.min(cut, MIDNIGHT), Math.max(cut, MIDNIGHT)]
    return `<div class="cal-name">${name}</div><div class="cal-row"><div class="cal-rail">
        <i class="december" style="width:${at(cut)}"><span>Dec<u>ember</u></span></i><i class="january" style="left:${at(cut)}"><span>Jan<u>uary</u></span></i>
        ${from === to ? '' : `<i class="moved" style="left:${at(from)};width:${at(to - from)}"></i>`}
        <b class="eye" style="left:${at(look.slot)}"></b>
        ${events.map((e, i) => `<b class="${near ? ['upper ','lower '][i] : ''}${e.status === 'repeat' ? 'copy' : (side === 'jo' ? e.jo : e.slot >= cut ? JANUARY : DECEMBER) === e.jo ? 'same' : 'other'}" style="left:${at(e.slot)}">${e.status === 'repeat' ? '=' : '$'}</b>`).join('')}</div></div>`
  }
  const chart = settings.server === 'u' ? flip : MIDNIGHT
  const hours = [[0,'Noon'],[24,'6 PM'],[48,'Midnight'],[72,'6 AM'],[96,'Noon'],[120,'6 PM']]
  return row('Jo', MIDNIGHT, 'jo')+row('Dashboard', flip)+row('Chart', chart)
    +`<div class="cal-name"></div><div class="cal-row hours"><div class="cal-rail">${hours.map(([slot, text]) => `<span style="left:${at(slot)}">${text}</span>`).join('')}</div></div>`
}

function screens(run) {
  const { payments, summary, chart, jo, look } = run
  const card = (name, right, note, body) => `<section class="screen${right === false ? ' off' : ''}" aria-label="${name}"><h3>${name}</h3>${body}
      <p class="verdict">${right === null ? '' : right ? '✓ ' : '✕ '}${note}</p></section>`
  const up = summary.change > 0
  const bar = month => month in chart ? `<li><i style="height:${chart[month] / 240}px"></i><b>${dollars(chart[month])}</b><span>${month}</span></li>` : ''
  const spent = Object.keys(MONTHS).filter(m => jo[m]).map(m => dollars(jo[m])+' in '+MONTHS[m]).join(', ')
  return card('Transactions', null, 'Shown in Jo’s time', `<ul class="listed">${payments.toReversed().map(e =>
      `<li><span>Transfer<small>${listed(e.slot)}</small></span><b>-${cash(e.amount)}</b></li>`).join('')}</ul>`)
    +card('Dashboard', run.dashboardRight, run.dashboardRight ? 'Same as Jo’s '+MONTHS[look.month] : `It means ${MONTHS[summary.month]}. Jo spent ${dollars(jo[look.month])} in ${MONTHS[look.month]}`,
      `<p class="figure"><span>Expenses This Month</span><b>${cash(summary.spending)}</b>${summary.change ? `<em>${up ? '↗' : '↘'} ${Math.abs(summary.change)}% vs last month</em>` : ''}</p>`)
    +card('Monthly chart', run.chartRight, run.chartRight ? 'Same as Jo’s months' : 'Jo spent '+spent, `<ul class="bars">${bar(DECEMBER)}${bar(JANUARY)}</ul>`)
}

function download(run) {
  const link = document.createElement('a')
  link.download = 'PressMonthPostgresTest.java'
  link.href = URL.createObjectURL(new Blob([monthsJunit([run], source.revision)], { type:'text/plain;charset=utf-8' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

export function renderMonths(code, { share, java }) {
  // While a thumb is held, every step is placed from where it was at the start, so dragging back undoes a push.
  let settings = readMonths(code), run, held = null, pushed = []
  const group = (id, label, options, hint = '') => `<div class="field"><p id="${id}-label">${label}</p>
      <div role="group" aria-labelledby="${id}-label" class="keys choice" id="${id}">${Object.entries(options).map(([value, text]) => `<button value="${value}">${text}</button>`).join('')}</div>${hint}</div>`
  $('#month-stage').innerHTML = `
    <section>
      <div class="eyebrow">Month end · Dec 31, 2026</div>
      <h1 id="month-title" aria-live="polite"></h1>
      <p id="month-reason" aria-live="polite"></p>
      <div class="month-board">
        <div class="calendar" aria-hidden="true"></div>
        <ul class="legend"><li><b>$</b> Payment</li><li><b>=</b> Copy of the receipt</li><li><i class="moved"></i> Not Jo’s month</li><li><i class="eye"></i> Jo looks</li></ul>
        <div class="slides">${STEPS.map((name, i) => `<div class="slide" data-step="${name}">
            <label for="slide-${name}">${NAMES[name]}</label><output for="slide-${name}"></output>
            <button data-move="-1" aria-label="${NAMES[name]} 15 minutes earlier">−</button>
            <input class="range" id="slide-${name}" type="range">
            <button data-move="1" aria-label="${NAMES[name]} 15 minutes later">+</button></div>`).join('')}</div>
        <h2 class="looks"></h2>
        <p class="meaning"></p>
        <div class="screens"></div>
      </div>
      <p class="month-start">FinanceFlow stores the exact moment of every payment, and that part is right. The month depends on whose midnight you use.
        The Dashboard files payments by UTC midnight, and the server’s clock decides which month is “this month”.
        The chart uses the server’s clock. FinanceFlow’s Docker setup runs it on UTC.</p>
      <a class="next-experiment" href="#spending">What counts as spending at all? →</a>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Clocks and retry">
        <div class="ticket-header"><h2>Set the clocks</h2></div>
        <button class="month-now" aria-label="Back to the result"></button>
        <div class="examples" role="group" aria-label="Examples">${Object.keys(EXAMPLES).map(name => `<button>${name}</button>`).join('')}</div>
        <div class="field"><div class="line"><label for="month-zone">Jo is in</label><select id="month-zone"></select></div>
          <button id="month-own">Use my time zone</button></div>
        ${group('month-server', 'The server’s clock runs on…', SERVERS)}
        ${group('month-retry', 'The first reply is lost. Jo retries…', RETRIES,
          '<p class="hint">Key A was on the first payment. Using it again tells the bank this is the same one.</p>')}
        <button id="share-month" class="primary">Share this run <span>↗</span></button>
        <div class="buttons"><a href="${blob(facts.service, facts.summaryStart, facts.summaryEnd)}" target="_blank" rel="noopener">Java month ↗</a>
          <a href="${blob(facts.repository, facts.sqlStart, facts.sqlEnd)}" target="_blank" rel="noopener">Chart SQL ↗</a>
          <a href="${java}" target="_blank" rel="noopener">Java transfer ↗</a>
          <button id="month-test">Save JUnit test ↓</button></div>
        <div class="paper-note">Fictional accounts · Local replay</div>
      </section>
    </div>`

  const slides = [...document.querySelectorAll('.slide')]
  function update() {
    run = trackMonths(settings)
    history.replaceState(null, '', '#'+run.path)
    $('#month-title').innerHTML = headline(run).split(/(?<=\.) /).map(text => `<span>${text}</span>`).join(' ')
    $('.month-now').innerHTML = `<span>${headline(run)}</span><b>↑</b>`
    $('#month-reason').textContent = explain(run)
    $('.calendar').innerHTML = calendar(run)
    $('.looks').textContent = 'What Jo sees at '+time(run.look.slot)+' on '+date(run.look.slot)
    $('.meaning').textContent = meaning(run)
    $('#month-stage .screens').innerHTML = screens(run)
    slides.forEach(slide => {
      const i = indexOf(slide), slot = settings.times[i], input = slide.querySelector('input')
      slide.hidden = i < 0
      if (i < 0) return
      // The thumbs share the calendar's scale, so the range is the whole timeline.
      Object.assign(input, { min:0, max:LAST })
      input.value = slot
      input.setAttribute('aria-valuetext', time(slot)+', '+date(slot))
      slide.querySelector('output').innerHTML = `${time(slot)} <small>${date(slot)}${pushed.includes(i) ? ' <em>moved</em>' : ''}</small>`
      for (const b of slide.querySelectorAll('button')) b.disabled = place(settings.times, i, slot + +b.dataset.move)[i] === slot
    })
    const zones = { ...CITIES, [settings.zone]:run.city }
    $('#month-zone').innerHTML = Object.keys(zones).map(zone => `<option value="${zone}"${zone === settings.zone ? ' selected' : ''}>${cityOf(zone)}</option>`).join('')
    for (const b of $('#month-server').children) b.ariaPressed = String(b.value === settings.server)
    for (const b of $('#month-retry').children) b.ariaPressed = String(b.value === settings.retry)
    for (const b of $('#month-stage .examples').children) b.ariaPressed = String('month/'+EXAMPLES[b.textContent] === run.path)
    $('#month-own').disabled = offsetOf(own()) === null || own() === settings.zone
  }
  const indexOf = slide => stepsOf(settings.retry).indexOf(slide.dataset.step)
  const change = next => { held = null; pushed = []; settings = { ...settings, ...next }; update() }
  const move = (from, i, slot) => {
    settings = { ...settings, times:place(from, i, slot) }
    pushed = settings.times.flatMap((t, j) => j !== i && t !== from[j] ? [j] : [])
    update()
  }
  // Making room for the retry can move the payment or the look.
  const chooseRetry = retry => {
    const steps = stepsOf(settings.retry), before = settings.times
    change(withRetry(settings, retry))
    pushed = stepsOf(retry).flatMap((step, i) => steps.includes(step) && before[steps.indexOf(step)] !== settings.times[i] ? [i] : [])
    update()
  }
  slides.forEach(slide => {
    const input = slide.querySelector('input')
    input.oninput = () => move(held ??= settings.times, indexOf(slide), +input.value)
    // A drag that ends where it began fires no change event.
    input.onchange = input.onpointerup = input.onpointercancel = input.onblur = () => { held = null }
    for (const b of slide.querySelectorAll('button')) b.onclick = () => {
      const i = indexOf(slide)
      move(settings.times, i, settings.times[i] + +b.dataset.move)
      if (b.disabled) input.focus()
    }
  })
  $('#month-zone').onchange = e => change({ zone:e.target.value })
  $('#month-own').onclick = () => { change({ zone:own() }); $('#month-zone').focus() }
  for (const b of $('#month-server').children) b.onclick = () => change({ server:b.value })
  for (const b of $('#month-retry').children) b.onclick = () => chooseRetry(b.value)
  for (const b of $('#month-stage .examples').children) b.onclick = () => change(readMonths(EXAMPLES[b.textContent]))
  $('.month-now').onclick = () => $('#month-title').scrollIntoView({ block:'start' })
  $('#share').disabled = false
  $('#share').onclick = $('#share-month').onclick = () => share(false, run.path)
  $('#month-test').onclick = () => download(run)
  update()
}
