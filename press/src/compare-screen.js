import './compare.css'
import { dollars, OPENING, parseAmount } from './tape.js'
import { compareOperations, LIMIT, readComparison } from './compare.js'

const $ = selector => document.querySelector(selector)
const names = { transfer:'Transfer', withdraw:'Withdrawal', deposit:'Deposit' }

function row({ operation, events }) {
  const last = events.at(-1)
  const receipts = events.map(({ status, ref }, index) => {
    const text = status === 'short' ? 'Low funds' : (status === 'repeat' ? 'Copy ' : '')+'#'+ref
    return `<li data-result="${status}" aria-label="Try ${index+1}, ${text}">${text}</li>`
  })
  const moved = last.wallet - OPENING
  return `<div class="operation">
    <div><h2>${names[operation]}</h2><span>${moved < 0 ? '−' : moved > 0 ? '+' : ''}${dollars(Math.abs(moved))} total</span></div>
    <ol aria-label="${names[operation]} receipts">${receipts.join('')}</ol>
    <strong>${dollars(last.wallet)}</strong>
  </div>`
}

function explain([transfer, withdrawal], { count, reuse }) {
  const sent = transfer.events.at(-1)
  if (!sent.ref && !transfer.events[0].ref) return 'Only the deposit goes through. The other two wallets start short, so there’s no transfer receipt to copy.'
  if (count === 1) return 'Suppose the first replies got lost. Retry all three and see which balances change.'
  if (!reuse) return 'Without a key, each transfer takes money again while funds last. Deposits and withdrawals never take a key.'
  return 'Key A brings back receipt #1. ' + (withdrawal.events.at(-1).status === 'short'
    ? 'The withdrawal runs low on funds. The deposit still goes through.'
    : 'Each withdrawal and deposit moves money again.')
}

export function renderComparison(code, { share, saveTest, java }) {
  let settings = readComparison(code)
  let runs
  $('#compare-stage').innerHTML = `
    <section aria-live="polite" aria-atomic="true">
      <div class="eyebrow">Compare retries · ${dollars(OPENING)} per wallet</div>
      <h1>What repeats?</h1>
      <p id="compare-why"></p>
      <div class="counter">
        <div class="counter-head"><span id="compare-count"></span><span>Balance</span></div>
        <div id="operations"></div>
      </div>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Compare settings">
        <div class="ticket-header"><h2>Three wallets</h2><button id="compare-reset">Reset</button></div>
        <label class="line field">Amount per try
          <span class="money"><span aria-hidden="true">$</span><input id="compare-amount" inputmode="decimal" autocomplete="off" aria-describedby="compare-error"></span>
        </label>
        <p id="compare-error" class="error" role="alert" hidden>Enter $0.01 to $999.99 with up to two decimals.</p>
        <div class="line field">Transfer key
          <div class="keys" role="group" aria-label="Transfer key">
            <button value="A">Reuse A</button><button value="_">Off</button>
          </div>
        </div>
        <p class="compare-note">Only transfers accept a key. Each wallet numbers its own receipts.</p>
        <div class="step-controls">
          <button id="compare-back" aria-label="One fewer attempt">−</button>
          <button id="compare-next">Retry all three ↻</button>
        </div>
        <button id="compare-share" class="primary">Share this run <span>↗</span></button>
        <div class="buttons"><a href="${java}" target="_blank" rel="noopener">Java source ↗</a>
          <button id="compare-test">Save JUnit test ↓</button></div>
        <div class="paper-note">Fictional accounts · Local replay</div>
      </section>
    </div>`

  const amount = $('#compare-amount')
  const keys = document.querySelectorAll('#compare-stage .keys button')
  function update() {
    const invalid = settings.amount === null
    const atLimit = settings.count === LIMIT
    amount.setAttribute('aria-invalid',String(invalid))
    $('#compare-error').hidden = !invalid
    $('#share').disabled = $('#compare-share').disabled = $('#compare-test').disabled = invalid
    $('#compare-back').disabled = invalid || settings.count === 1
    $('#compare-next').disabled = invalid || atLimit
    $('#compare-next').textContent = atLimit ? 'All '+LIMIT+' tries used' : 'Retry all three ↻'
    for (const button of keys) {
      button.disabled = invalid
      button.ariaPressed = String((button.value === 'A') === settings.reuse)
    }
    if (invalid) {
      $('#compare-why').textContent = 'Check the amount. Showing the last valid run.'
      return
    }
    runs = compareOperations(settings)
    history.replaceState(null,'','#'+runs[0].path)
    $('#compare-why').textContent = explain(runs,settings)
    $('#compare-count').textContent = settings.count+(settings.count === 1 ? ' try' : ' tries')+' × '+dollars(settings.amount)
    $('#operations').innerHTML = runs.map(row).join('')
  }
  function load() {
    amount.value = dollars(settings.amount).slice(1)
    update()
  }
  amount.oninput = () => { settings.amount = parseAmount(amount.value); update() }
  for (const button of keys) button.onclick = () => { settings.reuse = button.value === 'A'; update() }
  $('#compare-back').onclick = () => { settings.count--; update() }
  $('#compare-next').onclick = () => { settings.count++; update() }
  $('#compare-reset').onclick = () => { settings = readComparison(); load() }
  $('#share').onclick = $('#compare-share').onclick = () => share(false,runs[0].path)
  $('#compare-test').onclick = () => saveTest(...runs)
  load()
}
