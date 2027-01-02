import './again.css'
import { how, more, notToday } from './how.js'
import { dollars, parseAmount, run as settled } from './tape.js'
import { settle } from '../engine/target/machine.js'
import { BUTTONS, MAX_PAY, MAX_TAPS, WORLDS, belongings, ending, everyButton, nameOn, pressAgain, readAgain, replies, story, tally } from './again.js'
import { againJunit } from './again-export.js'
import source from '../engine/target/source.json' with { type: 'json' }
import again from '../engine/target/again.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const file = path => 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+'/'+path
const nth = n => n+(['th', 'st', 'nd', 'rd'][n] ?? 'th')+' tap'

function download(run) {
  const link = document.createElement('a')
  link.download = 'PressAgainPostgresTest.java'
  link.href = URL.createObjectURL(new Blob([againJunit([run], source.revision)], { type:'text/plain;charset=utf-8' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

export function renderAgain(code, { share, saveTest, java }) {
  let settings = readAgain(code), run
  // Each button keeps its own amount and key while the visitor looks at another one.
  const kept = { o:10000, p:6000, [settings.act]:settings.amount }
  let key = settings.key
  $('#again-stage').innerHTML = `
    <section>
      <h1 id="again-title"></h1>
      <p id="again-reason"></p>
      <p class="sr" id="again-say" role="status"></p>
      <div class="again-board">
        <div class="again-hand">
          <button id="again-tap"><span></span></button>
          <div>
            <p id="again-count"></p>
            <div class="again-look"><span id="again-look-label"></span><button class="switch" role="switch" id="again-look" aria-labelledby="again-look-label"></button></div>
            <button id="again-over">Start over</button>
          </div>
        </div>
        <div class="again-lanes">${Object.keys(WORLDS).map(world => `<section data-world="${world}"><h2></h2><ol></ol><div class="again-end"><p></p><div></div></div></section>`).join('')}</div>
        <p class="not-today" hidden></p>
      </div>
      <a class="next-experiment" href="#session">Can a lost reply sign me out?</a>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Settings">
        <div class="ticket-header"><h2>Which button?</h2></div>
        <div class="examples" role="group" aria-label="Buttons">${Object.entries(BUTTONS).map(([act, { name }]) => `<button value="${act}">${name}</button>`).join('')}</div>
        <details class="ways"><summary id="again-tally"></summary>
          <p>Two taps each. It’s safe to try again when all three end the same.</p>
          <table><thead><tr><th></th><th>Never arrived</th><th>Answer lost</th><th>On its way</th></tr></thead><tbody></tbody></table></details>
        ${more(`<div class="line field" id="again-money"><label for="again-amount"></label>
          <span class="money">$<input id="again-amount" inputmode="decimal" autocomplete="off" aria-describedby="again-error"></span></div>
        <p id="again-error" class="error" hidden></p>
        <div class="line field" id="again-keyed"><label for="again-key">Retry key</label><button class="switch" role="switch" id="again-key" aria-label="Retry key"></button></div>
        <p class="field" id="again-plain">This button has nothing else to set.</p>`)}
        ${how(`<p>Jo gets no answer and can’t tell what happened to the tap. So the same taps run three times, once for each thing it could be. Only the last tap gets an answer.</p>
          <p>The browser runs FinanceFlow’s own Java for each button, one request at a time. An earlier tap that’s still on its way arrives after the last one, as late as it can. Taps at the same moment are in <a href="#parts">Parts</a>.</p>
          <p>If opening an account gets no answer, FinanceFlow’s app says “Failed to create account”, keeps the form open and doesn’t load the list again. The opening deposit comes from nowhere. FinanceFlow writes it on the new account without a payment.</p>
          <p>Jo looks by loading the accounts or the statement again. A sign-up has no list, so Jo tries to sign in.</p>`, `<a id="again-java" target="_blank" rel="noopener"></a>
          <button id="again-test">Save JUnit test</button>`)}
      </section>
    </div>`
  const amount = $('#again-amount'), tap = $('#again-tap'), over = $('#again-over'), look = $('#again-look'), keyed = $('#again-key')
  const lanes = [...document.querySelectorAll('.again-lanes > section')], choices = [...$('#again-stage .examples').children]
  const write = (element, text) => { if (element.textContent !== text) element.textContent = text }
  const fill = () => { if (settings.act === 'o' || settings.act === 'p') amount.value = dollars(settings.amount).slice(1) }

  function steps({ steps:taken, gone, looked, world, stopped }) {
    const row = (kind, who, what, heard) => `<li data-kind="${kind}"><span>${who}</span><b>${what}</b>${heard ? `<i>${heard}</i>` : ''}</li>`
    const looks = looked && (looked === 'there' ? row('look', 'Jo looks', 'It’s there', 'Jo stops') : row('look', 'Jo looks', 'Nothing yet'))
    const taps = taken.map(({ tap, status, heard }) => row(status, nth(tap)+(world === 'slow' && !heard ? ', late' : ''), replies[status] ?? nameOn(run.settings, tap), heard ? 'Jo hears this' : ''))
    const missing = gone.map(tap => row('gone', nth(tap), 'Lost'))
    // Jo looks before the last tap, or stops right after the first one.
    return (stopped ? [...taps, looks] : world === 'slow' ? [looks, ...taps] : [...missing, looks, ...taps]).filter(Boolean).join('')
  }

  // `grew` is how many things each lane had before the visitor's last tap. Only newer ones drop in.
  function update(grew) {
    const invalid = settings.amount === null
    amount.setAttribute('aria-invalid', String(invalid))
    $('#again-error').hidden = !invalid
    $('#share').disabled = $('#again-test').disabled = $('.again-board').inert = invalid
    if (!invalid) run = pressAgain(settings)
    const { act, taps } = run.settings, button = BUTTONS[act], told = invalid ? { title:'Check the amount.', reason:'Showing the last valid run.' } : story(run)
    write($('#again-title'), told.title)
    write($('#again-reason'), told.reason)
    write(tap.firstElementChild, button.press)
    tap.setAttribute('aria-label', button.press+', tap again')
    tap.disabled = taps === MAX_TAPS
    write($('#again-count'), taps === MAX_TAPS ? 'Jo tapped '+taps+' times and gives up.' : taps === 2 ? 'Jo tapped twice. Tap again?' : 'Jo tapped '+taps+' times. Again?')
    over.hidden = taps === 2
    $('.again-look').hidden = !button.look
    write($('#again-look-label'), button.look ?? '')
    look.ariaChecked = String(run.settings.look)
    for (const [i, lane] of run.lanes.entries()) {
      const at = lanes[i], things = belongings(run.settings, lane.end), end = ending(run.settings, lane.end)
      write(at.querySelector('h2'), WORLDS[lane.world][+(taps > 2)])
      const list = steps(lane)
      if (at.dataset.list !== list) { at.dataset.list = list; at.querySelector('ol').innerHTML = list }
      at.classList.toggle('bad', !lane.ok)
      const [words, pile] = at.querySelector('.again-end').children
      write(words, (lane.ok ? '✓ ' : '✕ ')+end)
      pile.innerHTML = things.map(([name, text], n) => `<span class="${n || !lane.ok && act === 'm' ? 'extra' : ''}${grew && n >= grew[i] ? ' drop' : ''}"><b>${name}</b>${text}</span>`).join('')
    }
    write($('#again-say'), told.title+' '+told.reason+' '+run.lanes.map(lane => WORLDS[lane.world][+(taps > 2)]+': '+ending(run.settings, lane.end)).join('. ')+'.')
    for (const b of choices) b.ariaPressed = String(b.value === act)
    const money = act === 'o' || act === 'p'
    $('#again-money').hidden = !money
    $('#again-keyed').hidden = act !== 'p'
    $('#again-plain').hidden = money
    write($('#again-money label'), act === 'o' ? 'Opening deposit' : 'Jo pays the Cafe')
    write($('#again-error'), act === 'o' ? 'Enter $0 to $999.99 with up to two decimals.' : 'Enter $0.01 to '+dollars(MAX_PAY)+' with up to two decimals.')
    keyed.ariaChecked = String(run.settings.key === 'A')
    $('#again-java').href = act === 'p' ? java : act === 's' ? file('backend/auth-service/src/main/java/com/financeflow/auth/service/AuthService.java')
      : file(again.service)+(act === 'o' ? '#L'+again.start+'-L'+again.end : '')
    write($('#again-java'), 'Java '+(act === 'p' ? 'transfer' : act === 's' ? 'sign-up' : 'accounts'))
    notToday('again', act === 'p' && run.settings.key === '_' && 'FinanceFlow’s app always sends a key.')
    for (const b of document.querySelectorAll('#again-stage .ways button')) b.ariaPressed = String('again/'+b.value === run.path)
    // Safari refuses more than 100 of these in 10 seconds. By now the board shows the run, and Share has its link.
    if (!invalid) try { history.replaceState(null, '', '#'+run.path) } catch {}
  }

  function load(next) {
    settings = next
    if (settings.act in kept) kept[settings.act] = settings.amount
    fill()
    update()
  }
  // Another button, the same number of taps.
  function choose(act) {
    settings = { ...settings, act, amount:kept[act] ?? 0, key:act === 'p' ? key : 'A', look:settings.look && act !== 'm' }
    fill()
    update()
  }

  const all = everyButton()
  $('#again-tally').textContent = tally(all)
  $('#again-stage .ways tbody').innerHTML = all.map(({ settings:{ act }, lanes, path }) => `<tr><th scope="row"><button value="${path.slice(6)}">${BUTTONS[act].name}</button></th>${lanes.map(lane => `<td${lane.ok ? '' : ' class="bad"'}>${ending({ act }, lane.end).replace('Named ', '')}</td>`).join('')}</tr>`).join('')
  for (const b of document.querySelectorAll('#again-stage .ways button')) b.onclick = () => { key = 'A'; load(readAgain(b.value)) }

  tap.onclick = () => {
    const before = run.lanes.map(lane => belongings(run.settings, lane.end).length)
    settings.taps++
    update(before)
    if (tap.disabled) over.focus({ preventScroll:true })
  }
  over.onclick = () => { settings.taps = 2; update(); tap.focus({ preventScroll:true }) }
  look.onclick = () => { settings.look = !settings.look; update() }
  keyed.onclick = () => { settings.key = key = settings.key === 'A' ? '_' : 'A'; update() }
  for (const b of choices) b.onclick = () => choose(b.value)
  amount.oninput = () => {
    const free = settings.act === 'o' && /^0*(?:\.0{0,2})?$/.test(amount.value.trim()) && /\d/.test(amount.value)
    const cents = free ? 0 : parseAmount(amount.value)
    settings.amount = cents !== null && (settings.act === 'o' || cents <= MAX_PAY) ? cents : null
    if (settings.amount !== null) kept[settings.act] = settings.amount
    update()
  }
  $('#share').onclick = () => share(false, run.path)
  // Payments have a test of their own already. It takes the three orders as three runs.
  $('#again-test').onclick = () => {
    const { act, amount, key } = run.settings
    if (act !== 'p') return download(run)
    saveTest(...[...new Set(run.lanes.map(lane => lane.order.length))].map(length => settled(settle, Array.from({ length }, () => ({ amount, key })))))
  }
  fill()
  update()
}
