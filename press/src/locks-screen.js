import './locks.css'
import { how, more, notToday } from './how.js'
import { OPENING, dollars, parseAmount } from './tape.js'
import { EXAMPLES, canMove, cancelledAt, crossing, everyOrder, readLocks, steps, story, tally } from './locks.js'
import { locksJunit } from './locks-export.js'
import source from '../engine/target/source.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const people = { j:'Jo', s:'Sam' }
const padlock = '<svg viewBox="0 0 40 48" aria-hidden="true"><path class="shackle" d="M10 24V14a10 10 0 0 1 20 0v10"/><rect x="3" y="21" width="34" height="25" rx="6"/><path class="hole" d="M20 30v7"/></svg>'

function download(run) {
  const link = document.createElement('a')
  link.download = 'PressLocksPostgresTest.java'
  link.href = URL.createObjectURL(new Blob([locksJunit([run], source.revision)], { type:'text/plain;charset=utf-8' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

export function renderLocks(code, { share, java }) {
  let settings = readLocks(code), run, at, listed
  const both = render => ['j', 's'].map(render).join('')
  const money = (who, label) => `<div class="line field"><label for="locks-${who}">${label}</label>
      <span class="money">$<input id="locks-${who}" inputmode="decimal" autocomplete="off" aria-describedby="locks-error"></span></div>`
  $('#locks-stage').innerHTML = `
    <section>
      <h1 id="locks-title"></h1>
      <p id="locks-reason"></p>
      <p class="sr" id="locks-say" role="status"></p>
      <div class="locks-board">
        <div class="locks-accounts">${both(who => `<div data-account="${who}">${padlock}<p>${people[who]} <b></b></p><span></span></div>`)}</div>
        <p class="locks-sum">Together <b></b></p>
        <div class="locks-payments">${both(who => `<section data-payment="${who}" aria-label="${people[who]}’s payment"><h2></h2><ol></ol></section>`)}</div>
        <div class="locks-moves">${both(who => `<button data-move="${who}"></button>`)}<button id="locks-second" hidden>One second later</button><button id="locks-again">Start over</button></div>
        <div class="locks-tape" role="group" aria-label="Steps so far"></div>
        <p class="not-today" hidden></p>
      </div>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Settings">
        <div class="ticket-header"><h2>Try another</h2></div>
        <div class="examples" role="group" aria-label="Examples">${Object.keys(EXAMPLES).map(name => `<button>${name}</button>`).join('')}</div>
        <details class="ways"><summary id="locks-tally"></summary>
          <p>One tile for each. Orange is Jo’s step, blue is Sam’s. ✕ goes wrong.</p>
          <div class="locks-orders" role="group" aria-labelledby="locks-tally"></div></details>
        ${more(`<div class="field"><p id="locks-order-label">Each payment locks…</p>
          <div role="group" aria-labelledby="locks-order-label" class="keys choice" id="locks-order">
            <button value="t">Jo’s first</button><button value="o">Its own first</button><button value="n">Nothing</button></div></div>
        ${money('j', 'Jo pays Sam')}${money('s', 'Sam pays Jo')}
        <p id="locks-error" class="error" hidden>Enter $0.01 to ${dollars(OPENING)} with up to two decimals.</p>`)}
        ${how(`<p>Jo and Sam start at ${dollars(OPENING)} each. FinanceFlow locks the account with the lower ID first, and here that’s Jo’s.</p>
          <p>The browser stops the Java transfer before each step. A real payment takes all three in milliseconds. PostgreSQL looks for payments that block each other after a one-second wait. A step here takes longer than that, so it cancels whoever started waiting last. When both start within a second, it can cancel either one.</p>
          <p><a href="https://github.com/PohTeyToe/FinanceFlow/issues/9" target="_blank" rel="noopener">Issue #9</a> fixed the old order. To show it here, today’s transfer asks for its two locks the old way.</p>
          <p>The list counts orders, not odds. Real payments don’t hit each one equally often.</p>`, `<a href="${java}" target="_blank" rel="noopener">Java transfer</a>
          <button id="locks-test">Save JUnit test</button>`)}
      </section>
    </div>`
  const amounts = { j:$('#locks-j'), s:$('#locks-s') }, field = { j:'jo', s:'sam' }
  const fill = () => { for (const who of 'js') amounts[who].value = dollars(settings[field[who]]).slice(1) }
  const write = (element, text) => { if (element.textContent !== text) element.textContent = text }

  function update(index) {
    const bad = [...'js'].filter(who => settings[field[who]] === null), invalid = bad.length > 0
    for (const who of 'js') amounts[who].setAttribute('aria-invalid', String(bad.includes(who)))
    $('#locks-error').hidden = !invalid
    // With a bad amount the board shows the last valid run and takes no taps.
    $('#share').disabled = $('#locks-test').disabled = $('.locks-board').inert = $('.locks-orders').inert = invalid
    if (!invalid) {
      run = crossing(settings)
      settings.tape = run.settings.tape
      at = Math.min(index ?? run.moments.length - 1, run.moments.length - 1)
      history.replaceState(null, '', '#'+run.path)
    }
    // Before the first step there is nothing to test.
    if (!run.settings.tape) $('#locks-test').disabled = true
    for (const b of $('#locks-stage .examples').children) b.ariaPressed = String(!invalid && 'locks/'+EXAMPLES[b.textContent] === run.path)
    for (const b of $('#locks-order').children) b.ariaPressed = String(b.value === settings.order)
    notToday('locks', { o:'FinanceFlow did this until December 14, 2026.', n:'FinanceFlow never does this.' }[run.settings.order])
    orders()
    paint(invalid)
  }

  // Every order there is, as a row of taps. One tap opens it.
  function orders() {
    const { order, jo, sam } = run.settings, key = [order, jo, sam].join()
    if (listed?.key !== key) {
      listed = { key, runs:everyOrder(run.settings) }
      write($('#locks-tally'), tally(run.settings, listed.runs))
      $('.locks-orders').innerHTML = listed.runs.map((other, i) => `<button data-order="${i}" ${other.stuck || other.wrong ? 'class="bad"' : ''}
        aria-label="${[...other.settings.tape].map(who => people[who]).join(', ')}. ${other.stuck ? 'Gets stuck' : other.wrong ? 'Goes wrong' : 'Both paid'}">${[...other.settings.tape].map(who => `<i class="${who}"></i>`).join('')}</button>`).join('')
      for (const b of $('.locks-orders').children) b.onclick = () => {
        settings.tape = listed.runs[+b.dataset.order].settings.tape
        update()
      }
    }
    for (const [i, b] of [...$('.locks-orders').children].entries()) b.ariaPressed = String(listed.runs[i].path === run.path)
  }

  function paint(invalid = false) {
    const m = run.moments[at], told = invalid ? { title:'Check the amount.', reason:'Showing the last valid run.' } : story(run, at)
    const free = run.settings.order === 'n', over = !!(m.j.ref && m.s.ref), stuck = m.event === 'd'
    write($('#locks-title'), told.title)
    write($('#locks-reason'), told.reason)
    write($('#locks-say'), told.title+' '+told.reason+' Jo has '+dollars(m.saved.j)+', Sam has '+dollars(m.saved.s)+'.')
    for (const who of 'js') {
      const account = $(`[data-account="${who}"]`), holder = m.holder[who], waits = [...'js'].find(other => m[other].waits === who)
      account.dataset.holder = holder ?? ''
      account.classList.toggle('no-lock', free)
      write(account.querySelector('b'), dollars(m.saved[who]))
      write(account.querySelector('span'), free ? 'No lock' : !holder ? 'Unlocked' : people[holder]+' has the lock'+(waits ? ', '+people[waits]+' waits' : ''))

      const payment = $(`[data-payment="${who}"]`), p = m[who], cancelled = cancelledAt(run, at, who)
      write(payment.querySelector('h2'), people[who]+' pays '+dollars(run.settings[field[who]]))
      const before = cancelled ? run.moments[cancelled - 1][who].done : 0
      payment.querySelector('ol').innerHTML = steps(run.settings, who).map((text, i) => {
        const state = cancelled ? (i <= before ? 'undone' : 'later') : i < p.done || p.ref ? 'done' : i === p.done ? (p.waits ? 'waiting' : 'next') : 'later'
        const value = free && p.read[i ? 's' : 'j'] !== null && i < 2 ? dollars(p.read[i ? 's' : 'j']) : ''
        const word = { done:'Done', waiting:'Waiting', undone:'Cancelled' }[state]
        return `<li data-state="${state}"><span>${text.replace(' balance', '<i> balance</i>')}</span>${value ? `<b>${value}</b>` : ''}${word ? `<span class="sr">. ${word}</span>` : ''}</li>`
      }).join('')
      const move = $(`[data-move="${who}"]`), can = canMove(m, who)
      move.hidden = over || stuck
      move.setAttribute('aria-disabled', String(!can))
      write(move, p.ref ? people[who]+' paid' : p.waits ? people[who]+' waits' : cancelled ? people[who]+' pays again' : people[who]+'’s next step')
    }
    $('#locks-again').hidden = !over
    $('#locks-second').hidden = !stuck
    const sum = m.saved.j + m.saved.s
    write($('.locks-sum b'), dollars(sum))
    $('.locks-sum').classList.toggle('is-off', sum !== 2 * OPENING)
    const held = $('.locks-tape').contains(document.activeElement)
    $('.locks-tape').innerHTML = run.moments.map(({ who, event }, i) => `<button data-at="${i}" ${who && event !== 'c' ? `class="${who}"` : ''} aria-pressed="${i === at}"
      aria-label="${i ? 'Step '+i+', '+people[who]+({ w:' has to wait', d:' has to wait too', c:' gets cancelled', p:' paid' }[event] ?? '') : 'Before the first step'}">${event === 'c' ? '✕' : i ? people[who] : 'Start'}</button>`).join('')
    for (const b of $('.locks-tape').children) b.onclick = () => { at = +b.dataset.at; paint() }
    if (held) $('.locks-tape').children[at].focus({ preventScroll:true })
  }

  for (const move of document.querySelectorAll('#locks-stage [data-move]')) move.onclick = () => {
    if (!canMove(run.moments[at], move.dataset.move)) return
    // Moving on from an earlier step starts another run from there.
    settings.tape = run.settings.tape.slice(0, at)+move.dataset.move
    update()
    if (move.hidden) $('.locks-moves button:not([hidden])').focus({ preventScroll:true })
  }
  $('#locks-second').onclick = () => {
    const cancelled = run.moments[at].who
    settings.tape = run.settings.tape.slice(0, at)+'b'
    update()
    $(`[data-move=${cancelled}]`).focus({ preventScroll:true })
  }
  $('#locks-again').onclick = () => {
    settings.tape = ''
    update()
    $('[data-move=j]').focus({ preventScroll:true })
  }
  for (const b of $('#locks-stage .examples').children) b.onclick = () => {
    settings = readLocks(EXAMPLES[b.textContent])
    fill()
    update()
  }
  // Another way to lock starts from the beginning, since the old steps mean something else there.
  for (const b of $('#locks-order').children) b.onclick = () => {
    // An amount that can't be paid goes back to the last good one.
    if (b.value !== settings.order) {
      settings = { order:b.value, jo:settings.jo ?? run.settings.jo, sam:settings.sam ?? run.settings.sam, tape:'' }
      fill()
    }
    update()
  }
  for (const who of 'js') amounts[who].oninput = () => {
    const cents = parseAmount(amounts[who].value)
    settings[field[who]] = cents !== null && cents <= OPENING ? cents : null
    update(at)
  }
  $('#share').onclick = () => share(false, run.path)
  $('#locks-test').onclick = () => download(run)
  fill()
  update()
}
