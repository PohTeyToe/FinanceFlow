import './tester.css'
import { how, more, notToday } from './how.js'
import { dollars } from './tape.js'
import { EXAMPLES, PIECES, readTester, someones, story, testBank } from './tester.js'
import { CHECKS, FIXES, SAYS, TAPS } from './tester-rules.js'
import { readJson, SAMPLE, readSettings } from './tester-settings.js'
import source from '../engine/target/source.json' with { type: 'json' }

const $ = selector => document.querySelector(selector)
const still = matchMedia('(prefers-reduced-motion: reduce)')
const file = 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+'/press/engine/retry-check.mjs'
const chip = ({ status, amount }, i, all) => ({
  paid:[all.slice(0, i).some(other => other.status === 'paid') ? 'again' : 'paid', dollars(amount)],
  repeat:[amount === all[0].amount ? 'copy' : 'wrong', 'Copy'], conflict:['no', 'No'], short:['no', 'No'], error:['no', 'Error']
})[status]

function save(name, text) {
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(new Blob([text], { type:'application/json' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

// What somebody typed about their API. It stays here until the page closes, and never leaves it.
let draft
function own(show) {
  draft ??= { url:SAMPLE.url, key:SAMPLE.key, body:JSON.stringify(SAMPLE.body, null, 2), amount:SAMPLE.amount, receipt:SAMPLE.receipt }
  show('Test your own API', `
    <p class="description">The same three checks, sent to an API on your computer. You need Node 22 and a test account. Never use real money.</p>
    <div class="own-api">
      <label>Where you pay<input name="url" inputmode="url" spellcheck="false" autocapitalize="off"></label>
      <label>What you send<textarea name="body" rows="5" spellcheck="false"></textarea></label>
      <div><label>Amount is at<input name="amount" spellcheck="false" autocapitalize="off"></label>
      <label>Receipt number is at<input name="receipt" spellcheck="false" autocapitalize="off"></label></div>
      <label>Retry key goes in<input name="key" spellcheck="false" autocapitalize="off"></label>
    </div>
    <p class="error" id="own-error" role="alert" hidden></p>
    <div class="own-save"><button class="primary" id="own-settings">1. Save settings</button>
      <a class="primary" id="own-checker" href="./retry-check.mjs" download>2. Save checker</a></div>
    <p class="description">Then run this where you saved them:</p>
    <pre class="command">TOKEN=… node retry-check.mjs retry-check.json</pre>
    <details><summary>Sign-in, balance and CI</summary>
      <p>The settings send <code>Authorization: Bearer \${TOKEN}</code> and the checker takes TOKEN from your environment, so the file holds no secret. Change or remove it under <code>headers</code>. In PowerShell, set it first with <code>$env:TOKEN = "…"</code>.</p>
      <p>Without a balance it only compares receipt numbers. To count the money, add <code>"balance": {"url": "…", "at": "balance"}</code>. A dot goes one level in, such as <code>data.0.balance</code>. It waits until the balance has been still for 3 seconds. If yours is slower, add <code>"settle": 10</code>.</p>
      <p>It sends up to 37 payments of that amount, the last two of twice that, and stops early if the first two don’t work. For a test system on another computer, add <code>--test-server</code>. It exits 0 if all three checks are fine, 1 if one isn’t and 2 if it can’t tell. <code>--json</code> prints the details.</p>
      <p><a href="${file}" target="_blank" rel="noopener">Checker source</a> · <a href="./retry-check.sha256" download>SHA-256</a></p></details>`)
  const fields = [...document.querySelectorAll('.own-api [name]')]
  function read() {
    let body
    try { body = readJson(draft.body) } catch (error) { throw error instanceof SyntaxError ? Error('What you send isn’t valid JSON yet.') : error }
    const settings = { url:draft.url.trim(), headers:SAMPLE.headers, key:draft.key.trim(), body, amount:draft.amount.trim(), receipt:draft.receipt.trim() }
    readSettings(settings)
    return settings
  }
  function check() {
    let problem = ''
    try { read() } catch (error) { problem = error.message }
    $('#own-error').textContent = problem
    $('#own-error').hidden = !problem
    $('#own-settings').disabled = !!problem
  }
  for (const field of fields) {
    field.value = draft[field.name]
    field.oninput = () => { draft[field.name] = field.value; check() }
  }
  $('#own-settings').onclick = () => save('retry-check.json', JSON.stringify(read(), null, 2)+'\n')
  check()
}

export function renderTester(code, { show, share }) {
  let bank = readTester(code)
  $('#tester-stage').innerHTML = `
    <section>
      <h1 id="tester-title"></h1>
      <p id="tester-reason"></p>
      <p class="sr" id="tester-say" role="status"></p>
      <div class="tester-board">
        <ol>${Object.entries(CHECKS).map(([check, { name }]) => `<li data-check="${check}">
          <i aria-hidden="true"></i><h2>${name}</h2><p class="tester-says"></p>
          <div class="tester-taps" aria-hidden="true"></div><p class="tester-fix"></p></li>`).join('')}</ol>
        <p class="not-today" hidden></p>
      </div>
      <a class="next-experiment" href="#retry">What else can you change on a retry?</a>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Settings">
        <div class="ticket-header"><h2>Test a bank</h2></div>
        <div class="examples" role="group" aria-label="Examples">${Object.keys(EXAMPLES).map(name => `<button>${name}</button>`).join('')}</div>
        <button class="primary" id="tester-own">Test your own API</button>
        ${more(`<div class="tester-pieces" role="group" aria-label="What the bank does">${Object.entries(PIECES).map(([part, { name }]) =>
          `<div class="line"><span id="tester-${part}">${name}</span><button class="switch" role="switch" data-part="${part}" aria-labelledby="tester-${part}"></button></div>`).join('')}</div>`)}
        ${how(`<p>Each check starts a new bank with ${dollars(50000)} and pays ${dollars(6000)}. The last one asks for ${dollars(6100)}. The browser runs the Java transfer for every tap and leaves out the parts you switch off. Without the comparison, the bank goes by the key alone and answers as if the first request had come again.</p>
          <p>${TAPS} at once is the worst timing: without a line, they have all looked for a receipt before one is saved. Then one more try comes later.</p>
          <p>The checks see what a customer sees. They can’t see a spare part that’s missing, as long as the others do its job.</p>
          <p>Your own API gets the same checks over HTTP from your computer. There, five at once is a real race, so the checker runs it five times. This page never contacts your API. It compares receipt numbers, and counts the money if you tell it where your balance is. When the answers don’t prove anything, it says it can’t tell.</p>`, `<a href="${file}" target="_blank" rel="noopener">Checker source</a>
          <a href="./retry-check.mjs" download>Save checker</a>`)}
      </section>
    </div>`
  const write = (element, text) => { if (element.textContent !== text) element.textContent = text }
  const switches = [...document.querySelectorAll('.tester-pieces button')]

  function update(moves = true) {
    const run = bank.result ? someones(bank) : testBank(bank.out)
    const told = story(run, bank.out), says = SAYS[run.counted]
    write($('#tester-title'), told.title)
    write($('#tester-reason'), told.reason)
    write($('#tester-say'), told.title+' '+run.checks.map(({ check, letter }) => CHECKS[check].name+': '+says[check][letter]).join(' '))
    for (const { check, letter, events } of run.checks) {
      const row = $('[data-check='+check+']')
      row.dataset.kind = letter === 'k' ? 'ok' : 'td'.includes(letter) ? 'bad' : 'odd'
      write(row.querySelector('i'), letter === 'k' ? '✓' : 'td'.includes(letter) ? '✕' : '!')
      write(row.querySelector('.tester-says'), says[check][letter])
      write(row.querySelector('.tester-fix'), FIXES[check][letter] ?? '')
      const taps = row.querySelector('.tester-taps')
      taps.hidden = !events
      taps.innerHTML = (events ?? []).map((event, i, all) => {
        const [kind, text] = chip(event, i, all), together = check === 'race' && i < TAPS
        return `<b data-kind="${kind}" ${together ? 'class="together"' : ''} style="--i:${check === 'race' ? (together ? 1 : 4) : i * 3}">${text}</b>`
      }).join('')
      taps.classList.toggle('falling', moves && !still.matches)
    }
    for (const b of $('#tester-stage .examples').children) b.ariaPressed = String(!bank.result && (EXAMPLES[b.textContent] === (bank.out || '0')))
    for (const b of switches) b.setAttribute('aria-checked', String(!bank.out?.includes(b.dataset.part)))
    // Somebody's API has no parts to switch.
    $('#tester-stage .more').hidden = !!bank.result
    notToday('tester', bank.result ? 'Someone’s own API. This came in a link, so nobody checked it here.' : bank.out && 'This bank isn’t FinanceFlow. FinanceFlow has every part and passes all three.')
    // Safari refuses more than 100 of these in 10 seconds. By now the board shows the run, and Share has its link.
    try { history.replaceState(null, '', '#'+run.path) } catch {}
    $('#share').onclick = () => share(false, run.path)
  }

  for (const b of switches) b.onclick = () => {
    const { part } = b.dataset
    bank = { out:Object.keys(PIECES).filter(other => bank.out.includes(other) !== (other === part)).join('') }
    update()
  }
  for (const b of $('#tester-stage .examples').children) b.onclick = () => { bank = readTester(EXAMPLES[b.textContent]); update() }
  $('#tester-own').onclick = () => own(show)
  $('#share').disabled = false
  update(false)
}
