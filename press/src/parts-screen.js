import './parts.css'
import { how, more, notToday } from './how.js'
import { OPENING, dollars, parseAmount } from './tape.js'
import { EXAMPLES, PARTS, everyBuild, readParts, story, tally, tapPay } from './parts.js'
import { partsJunit } from './parts-export.js'
import source from '../engine/target/source.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const still = matchMedia('(prefers-reduced-motion: reduce)')
const file = path => 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+'/backend/'+path

function download(run) {
  const link = document.createElement('a')
  link.download = 'PressPartsPostgresTest.java'
  link.href = URL.createObjectURL(new Blob([partsJunit([run], source.revision)], { type:'text/plain;charset=utf-8' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

const stamp = tap => ({ paid:'Paid '+dollars(tap.amount), repeat:'Copy of #1', error:'Error', short:'Not enough money' })[tap.status]
const list = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ')+' and '+names.at(-1)

export function renderParts(code, { share, java }) {
  let settings = readParts(code), run, listed
  $('#parts-stage').innerHTML = `
    <section>
      <h1 id="parts-title"></h1>
      <p id="parts-reason"></p>
      <p class="sr" id="parts-say" role="status"></p>
      <div class="parts-board">
        <div class="parts-taps"><p id="parts-when">Jo taps Pay twice</p>
          <div role="group" aria-labelledby="parts-when"><button value="t">At once</button><button value="a">One, then one</button></div></div>
        <div class="parts-drop">
          <p>First tap</p><p>Second tap</p>
          ${Object.entries(PARTS).map(([part, { name, does }]) => `<button data-part="${part}"><b>${name}</b><span>${does}</span><i></i></button>`).join('')}
          <div class="parts-tap"></div><div class="parts-tap"></div>
        </div>
        <p class="parts-sum"><span>Jo has <b></b></span><span>Cafe has <b></b></span></p>
        <p class="not-today" hidden></p>
      </div>
      <a class="next-experiment" href="#wallets">Can a payment that got a no go through later?</a>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Settings">
        <div class="ticket-header"><h2>Try another</h2></div>
        <div class="examples" role="group" aria-label="Examples">${Object.keys(EXAMPLES).map(name => `<button>${name}</button>`).join('')}</div>
        <details class="ways"><summary id="parts-tally"></summary>
          <p>Each tile is one bank. A filled square is a part that’s in. ✕ pays twice.</p>
          ${['At once', 'One, then one'].map((name, i) => `<p id="parts-ways-${i}">${name}</p><div class="parts-ways" role="group" aria-labelledby="parts-ways-${i}"></div>`).join('')}</details>
        ${more(`<div class="line field"><label for="parts-amount">Jo pays the Cafe</label>
          <span class="money">$<input id="parts-amount" inputmode="decimal" autocomplete="off" aria-describedby="parts-error"></span></div>
        <p id="parts-error" class="error" hidden>Enter $0.01 to ${dollars(OPENING)} with up to two decimals.</p>`)}
        ${how(`<p>Jo starts at ${dollars(OPENING)}. Both taps carry the same retry key. Without a key none of the three parts does anything.</p>
          <p>The browser runs the Java transfer for each tap. Taking out the line skips its lock on the key, and taking out the search makes it come back empty. The last part is a <a href="${file('init-db.sql')}" target="_blank" rel="noopener">UNIQUE rule</a> on the key in PostgreSQL. When it refuses a row, the whole payment is undone.</p>
          <p>At once is the worst timing: without the line, both taps have looked for a receipt before either is saved. If the second one looks a moment later, it finds the receipt and gets a copy. Either tap can win. Here it’s the first.</p>
          <p>After an error, FinanceFlow’s app asks the bank what happened, and that uses the same search. With the search in, it gets the receipt. Without it, the bank says the payment was cancelled, although Jo paid.</p>`, `<a href="${java}" target="_blank" rel="noopener">Java transfer</a>
          <button id="parts-test">Save JUnit test</button>`)}
      </section>
    </div>`
  const amount = $('#parts-amount'), drop = $('.parts-drop'), gates = [...drop.querySelectorAll('[data-part]')], taps = [...drop.querySelectorAll('.parts-tap')]
  const times = [...document.querySelectorAll('.parts-taps button')]
  const write = (element, text) => { if (element.textContent !== text) element.textContent = text }
  const fill = () => { amount.value = dollars(settings.amount).slice(1) }

  // The taps fall from the top to where they ended. They only move after someone touched something.
  function fall() {
    for (const tap of taps) for (const move of tap.getAnimations()) move.cancel()
    if (still.matches) return
    const { out, together } = run.settings, [l, r, k] = gates, height = taps[0].offsetHeight + 6
    const top = drop.firstElementChild.offsetTop, above = gate => gate.offsetTop - height, end = taps[0].offsetTop
    const stop = taps[1].offsetTop, first = [[0, top], [250, top], [1050, end]]
    const second = together && out.includes('l')
      // Side by side past the search. The first one is saved while the second waits to move money.
      ? [[0, top], [250, top], [750, above(k)], [1300, above(k)], [1750, stop]]
      : together ? [[0, top], [250, top], [400, above(l)], [1150, above(l)], [1750, stop]]
      : [[0, top], [1300, top], [2000, stop]]
    for (const [i, path] of [first, second].entries()) {
      const tap = taps[i], last = path.at(-1)[0]
      tap.classList.add('falling')
      const move = tap.animate(path.map(([at, y]) => ({ offset:at / last, transform:`translateY(${y - tap.offsetTop}px)`, easing:'cubic-bezier(.5,0,.75,.6)' })), last)
      move.onfinish = move.oncancel = () => { if (!tap.getAnimations().some(other => other !== move)) tap.classList.remove('falling') }
    }
  }

  function update(moves = true) {
    const invalid = settings.amount === null
    amount.setAttribute('aria-invalid', String(invalid))
    $('#parts-error').hidden = !invalid
    // With a bad amount the board shows the last valid run and takes no taps.
    $('#share').disabled = $('#parts-test').disabled = $('.parts-board').inert = invalid
    for (const group of document.querySelectorAll('.parts-ways')) group.inert = invalid
    if (!invalid) run = tapPay(settings)
    const { out, together } = run.settings, told = invalid ? { title:'Check the amount.', reason:'Showing the last valid run.' } : story(run)
    write($('#parts-title'), told.title)
    write($('#parts-reason'), told.reason)
    write($('#parts-say'), told.title+' '+told.reason+' Jo has '+dollars(run.wallet)+', the Cafe has '+dollars(run.till)+'.')
    for (const b of $('#parts-stage .examples').children) b.ariaPressed = String(!invalid && 'parts/'+EXAMPLES[b.textContent] === run.path)
    for (const b of times) b.ariaPressed = String((b.value === 't') === together)
    for (const gate of gates) {
      const gone = out.includes(gate.dataset.part)
      gate.classList.toggle('gone', gone)
      write(gate.querySelector('span'), gone ? 'Taken out.' : PARTS[gate.dataset.part].does)
      write(gate.lastElementChild, gone ? 'Put back' : 'Take out')
    }
    for (const [i, tap] of run.taps.entries()) {
      taps[i].dataset.end = tap.end
      taps[i].dataset.kind = i && tap.status === 'paid' ? 'again' : tap.status
      write(taps[i], stamp(tap))
    }
    const sums = document.querySelectorAll('.parts-sum b')
    write(sums[0], dollars(run.wallet))
    write(sums[1], dollars(run.till))
    $('.parts-sum').classList.toggle('is-off', run.payments > 1)
    notToday('parts', out && 'FinanceFlow has all three parts.')
    ways()
    if (moves && !invalid) fall()
    // Safari refuses more than 100 of these in 10 seconds. By now the board shows the run, and Share has its link.
    if (!invalid) try { history.replaceState(null, '', '#'+run.path) } catch {}
  }

  // Every bank there is. One tap opens it.
  function ways() {
    if (listed?.amount !== run.settings.amount) {
      listed = { amount:run.settings.amount, runs:everyBuild(run.settings.amount) }
      write($('#parts-tally'), tally(listed.runs))
      const half = listed.runs.length / 2
      for (const [side, group] of document.querySelectorAll('.parts-ways').entries()) {
        group.innerHTML = listed.runs.slice(side * half, (side + 1) * half).map(({ settings:{ out }, payments }) => `<button ${payments > 1 ? 'class="bad"' : ''}
          aria-label="${out ? 'Without '+list([...out].map(part => PARTS[part].without)) : 'All three parts'}. Pays ${payments > 1 ? 'twice' : 'once'}">${Object.keys(PARTS).map(part => `<i${out.includes(part) ? ' class="gone"' : ''}></i>`).join('')}</button>`).join('')
        for (const [i, b] of [...group.children].entries()) b.onclick = () => { settings = { ...listed.runs[side * half + i].settings }; update() }
      }
    }
    for (const [i, b] of document.querySelectorAll('.parts-ways button').entries()) b.ariaPressed = String(listed.runs[i].path === run.path)
  }

  for (const gate of gates) gate.onclick = () => {
    const { part } = gate.dataset
    settings.out = Object.keys(PARTS).filter(other => settings.out.includes(other) !== (other === part)).join('')
    update()
  }
  // The same one again taps again.
  for (const b of times) b.onclick = () => { settings.together = b.value === 't'; update() }
  for (const b of $('#parts-stage .examples').children) b.onclick = () => { settings = readParts(EXAMPLES[b.textContent]); fill(); update() }
  amount.oninput = () => {
    const cents = parseAmount(amount.value)
    settings.amount = cents !== null && cents <= OPENING ? cents : null
    update(false)
  }
  $('#share').onclick = () => share(false, run.path)
  $('#parts-test').onclick = () => download(run)
  fill()
  update(false)
}
