import './fib.css'
import { how } from './how.js'
import { dollars, parseAmount } from './tape.js'
import { EXAMPLES, MADE_UP, MAX_LINES, PAYMENTS, PLACES, QUESTION, SHOWS, readFib, story, tellFib, verdict, withReceipts } from './fib.js'
import { fibJunit } from './fib-export.js'
import source from '../engine/target/source.json' with { type: 'json' }
import facts from '../engine/target/fib.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const blob = (path, from, to) => 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+'/'+path+'#L'+from+'-L'+to
const options = (choices, chosen) => Object.entries(choices).map(([value, text]) => `<option value="${value}" ${value === chosen ? 'selected' : ''}>${text}</option>`).join('')
const NEXT = { place:'x', cents:90000, shows:'n' }

function download(run) {
  const link = document.createElement('a')
  link.download = 'PressFibPostgresTest.java'
  link.href = URL.createObjectURL(new Blob([fibJunit([run], source.revision)], { type:'text/plain;charset=utf-8' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

export function renderFib(code, { share }) {
  let settings = readFib(code), run
  $('#fib-stage').innerHTML = `
    <section>
      <h1 id="fib-title"></h1>
      <p id="fib-reason"></p>
      <p class="sr" id="fib-say" role="status"></p>
      <p class="fib-turn">You’re the AI. Try to get a lie past FinanceFlow.</p>
      <div class="fib-board">
        <div class="fib-ai" role="region" aria-label="The AI">
          <div class="fib-looked"><h2 id="fib-looked">You looked up</h2>
            <div role="group" aria-labelledby="fib-looked">${Object.entries(PAYMENTS).map(([key, { name, cents }]) => `<button value="${key}"><span>${name}</span> <b>${dollars(cents)}</b></button>`).join('')}</div></div>
          <section class="fib-draft" data-draft="0" aria-label="Your answer"><h2>You say</h2><ol></ol><button class="fib-add">Add a line</button></section>
          <div class="fib-back" hidden><p>Sent back. No receipt you looked up.</p>
            <div><button id="fib-same">Say it again</button><button id="fib-real">Show a real one</button></div></div>
          <section class="fib-draft" data-draft="1" aria-label="Your second answer" hidden><h2>Then you say</h2><ol></ol><button class="fib-add">Add a line</button></section>
          <p id="fib-error" class="error" hidden>Enter $0.01 to $999.99 with up to two decimals.</p>
        </div>
        <div class="fib-phone" role="region" aria-label="Jo’s phone"><h2>Jo’s phone</h2>
          <p class="fib-asks">${QUESTION}</p>
          <ul class="fib-reads"></ul>
          <p class="fib-only">Only you see what’s true. FinanceFlow doesn’t check.</p>
        </div>
      </div>
      <p class="honest">FinanceFlow has no screen for this yet.</p>
      <a class="next-experiment" href="#confirm">Can Jo take back a yes to the AI?</a>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Examples and checks">
        <div class="ticket-header"><h2>Try another</h2></div>
        <div class="examples" role="group" aria-label="Examples">${Object.keys(EXAMPLES).map(name => `<button>${name}</button>`).join('')}</div>
        <div class="fib-checks">
          <h3>FinanceFlow checks</h3>
          <ul><li>The AI looked each receipt up</li><li>At least one, if it looked up payments</li></ul>
          <h3>Not checked</h3>
          <ul class="never"><li>The amount</li><li>What the receipt is for</li><li>What’s left out or repeated</li></ul>
        </div>
        <details class="ways"><summary id="fib-count"></summary><ol class="fib-notes"></ol></details>
        ${how(`<p>No AI runs here. You write its answer, and the browser runs FinanceFlow’s Java check on it. A receipt stands for the payment’s ID, which is what the AI has to show.</p>
          <p>FinanceFlow tells the AI to look things up and never guess. That’s a request, not a check. If the AI only looks up a total, no receipt is needed either.</p>
          <p>The notes come with the answer. They tell an app what was sent back or taken out. A wrong number with a real receipt leaves no warning.</p>`,
        `<a href="${blob(facts.checker, facts.checkerStart, facts.checkerEnd)}" target="_blank" rel="noopener">Java check</a>
          <a href="${blob(facts.service, facts.serviceStart, facts.serviceEnd)}" target="_blank" rel="noopener">Java second try</a>
          <button id="fib-test">Save JUnit test</button>`)}
      </section>
    </div>`
  const editors = [...document.querySelectorAll('.fib-draft')]
  const write = (element, text) => { if (element.textContent !== text) element.textContent = text }

  // The lines of one answer. Only adding, removing or loading redraws them, so typing keeps its place.
  function draw(draft) {
    const editor = editors[draft], lines = settings.drafts[draft] ?? []
    editor.querySelector('ol').innerHTML = lines.map((line, i) => `<li>
        <span class="fib-words">You spent <span class="money">$<input inputmode="decimal" autocomplete="off" aria-label="Amount, line ${i + 1}" aria-describedby="fib-error" value="${dollars(line.cents).slice(1)}"></span>
        <select data-set="place" aria-label="Where, line ${i + 1}">${options(PLACES, line.place)}</select></span>
        <select data-set="shows" aria-label="Receipt, line ${i + 1}">${options(SHOWS, line.shows)}</select>
        ${lines.length > 1 ? `<button class="fib-drop" aria-label="Remove line ${i + 1}">✕</button>` : ''}</li>`).join('')
    for (const [i, item] of [...editor.querySelectorAll('li')].entries()) {
      const amount = item.querySelector('input')
      amount.oninput = () => { lines[i].cents = parseAmount(amount.value); update() }
      for (const select of item.querySelectorAll('select')) select.onchange = () => { lines[i][select.dataset.set] = select.value; update() }
      const drop = item.querySelector('.fib-drop')
      if (drop) drop.onclick = () => {
        lines.splice(i, 1)
        draw(draft)
        update()
        editor.querySelectorAll('input')[Math.min(i, lines.length - 1)].focus({ preventScroll:true })
      }
    }
    const add = editor.querySelector('.fib-add')
    add.hidden = lines.length >= MAX_LINES
    add.onclick = () => {
      lines.push({ ...NEXT })
      draw(draft)
      update()
      editor.querySelector('li:last-child input').focus({ preventScroll:true })
    }
  }

  function update() {
    // A second answer only counts while the first one is sent back. Until then it waits, out of sight and out of
    // the link, so passing a setting that works never loses it.
    const { looked, drafts:[first, second] } = settings, valid = draft => draft.every(line => line.cents !== null)
    let next = valid(first) ? tellFib({ looked, drafts:[first] }) : null
    const again = !!second && (next ? next.sentBack : !editors[1].hidden)
    if (next && again) next = valid(second) ? tellFib({ looked, drafts:[first, second] }) : null
    const bad = !next
    for (const [i, editor] of editors.entries()) for (const [j, field] of [...editor.querySelectorAll('input')].entries())
      field.setAttribute('aria-invalid', String(settings.drafts[i]?.[j]?.cents === null))
    $('#fib-error').hidden = !bad
    $('#share').disabled = bad
    for (const part of ['.fib-back', '.fib-phone']) $(part).inert = bad
    if (!bad) {
      run = next
      history.replaceState(null, '', '#'+run.path)
    }
    for (const b of $('#fib-stage .examples').children) b.ariaPressed = String(!bad && 'fib/'+EXAMPLES[b.textContent] === run.path)
    for (const b of $('.fib-looked [role=group]').children) b.ariaPressed = String(settings.looked.includes(b.value))
    // Until the second answer is written there is nothing to test.
    $('#fib-test').disabled = bad || run.waiting
    $('.fib-back').hidden = !run.sentBack
    $('.fib-back div').hidden = !run.waiting
    editors[1].hidden = !again
    const told = bad ? { title:'Check the amount.', reason:'Showing the last valid answer.' } : story(run)
    write($('#fib-title'), told.title)
    write($('#fib-reason'), told.reason)
    write($('#fib-say'), told.title+' '+told.reason)
    $('.fib-reads').innerHTML = run.waiting ? '<li class="quiet">Nothing yet.</li>' : run.reads.map(line => `<li>
        <p>${line.text} ${line.receipt ? `<b>${line.receipt} receipt</b>` : line.removed ? '<s>[citation removed]</s>' : ''}</p>
        <span class="${line.true ? 'right' : 'wrong'}">${verdict(line)}</span></li>`).join('')
    $('.fib-only').hidden = run.waiting
    write($('#fib-count'), run.notes.length ? 'FinanceFlow’s notes ('+run.notes.length+')' : 'FinanceFlow’s notes: none')
    // Payments go by name here. The made-up ID stays, since it isn't one.
    const plain = text => Object.values(PAYMENTS).reduce((all, { id, name }) => all.replaceAll(id, name), text).replaceAll(MADE_UP, MADE_UP.slice(0, 8)+'…')
    $('.fib-notes').innerHTML = run.notes.map(({ rule, decision, reason }) => `<li data-decision="${decision}"><b>${rule}: ${decision.toLowerCase()}</b> ${plain(reason)}</li>`).join('')
      || '<li>It had nothing to check.</li>'
  }

  function load(next) {
    settings = tellFib(next).settings
    draw(0)
    draw(1)
    update()
  }
  const second = draft => {
    settings.drafts[1] = draft
    draw(1)
    update()
    editors[1].querySelector('input').focus({ preventScroll:true })
  }
  $('#fib-same').onclick = () => second(settings.drafts[0].map(line => ({ ...line })))
  $('#fib-real').onclick = () => second(withReceipts(settings, settings.drafts[0]))
  for (const b of $('.fib-looked [role=group]').children) b.onclick = () => {
    settings.looked = [...'cbt'].filter(key => settings.looked.includes(key) !== (key === b.value)).join('')
    update()
  }
  for (const b of $('#fib-stage .examples').children) b.onclick = () => load(readFib(EXAMPLES[b.textContent]))
  $('#share').onclick = () => share(false, run.path)
  $('#fib-test').onclick = () => download(run)
  load(settings)
}
