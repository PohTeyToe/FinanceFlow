import './receipts.css'
import { dollars, labels, OPENING, parseAmount } from './tape.js'
import { checkReceipt, readReceipts } from './receipts.js'

const $ = selector => document.querySelector(selector)
const input = key => $('#price-'+key)
const field = (key,label) => `<label class="line">
  ${label}
  <span class="money"><span aria-hidden="true">$</span><input id="price-${key}" inputmode="decimal" autocomplete="off" aria-describedby="price-error"></span>
</label>`

function explain({ key, ref, receiptBalance, wallet }) {
  if (!ref) return ['No receipt.', 'The bank refused payment '+key+' for low funds. Retrying with the same key gets the same no.']
  if (receiptBalance === wallet) return ['Same balance.', 'No money moved between payment '+key+' and its retry. The copy matches the wallet at that point.']
  return [dollars(receiptBalance-wallet)+' too high.', 'Receipt #'+ref+' shows the balance before payment B. Retrying A returns that old balance.']
}

export function renderReceipts(code, { share, saveTest, java }) {
  let settings = readReceipts(code)
  let run
  $('#receipts-stage').innerHTML = `
    <section>
      <div class="eyebrow">Balance check · ${dollars(OPENING)} start</div>
      <div aria-live="polite" aria-atomic="true">
        <h1 id="receipt-gap"></h1>
        <p id="receipt-why"></p>
      </div>
      <div class="balance-case">
        <div class="readouts">
          <div><span id="copy-label"></span><strong id="on-copy"></strong></div>
          <div>Wallet at retry<strong id="at-retry"></strong></div>
        </div>
        <table aria-label="Balances after each request">
          <thead><tr><th>Request</th><th>Result</th><th>Receipt</th><th>Wallet</th></tr></thead>
          <tbody></tbody>
        </table>
      </div>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Purchase settings">
        <div class="ticket-header"><h2>Pay, then retry</h2><button id="receipt-reset">Reset</button></div>
        ${field('A','Payment A')}
        ${field('B','Payment B')}
        <div class="keys" role="group" aria-label="Which payment to retry">
          <button value="A">Retry A</button><button value="B">Retry B</button>
        </div>
        <div class="purchase">
          ${field('C','New purchase C')}
          <div class="buttons"><button id="try-copy">Try receipt balance</button><button id="try-wallet">Try wallet balance</button></div>
          <p id="price-error" class="error" role="alert" hidden>Enter $0.01 to $999.99 with up to two decimals.</p>
          <p id="purchase-result" role="status"></p>
        </div>
        <button class="primary" id="share-receipts">Share this run <span>↗</span></button>
        <div class="buttons"><a href="${java}" target="_blank" rel="noopener">Java transfers ↗</a>
          <button id="receipt-test">Save JUnit test ↓</button></div>
        <div class="paper-note">Fictional accounts · Local replay</div>
      </section>
    </div>`

  const choices = document.querySelectorAll('#receipts-stage .keys button')
  function update() {
    for (const button of choices) button.ariaPressed = String(button.value === settings.retry)
    const invalid = Object.values(settings).includes(null)
    $('#price-error').hidden = !invalid
    $('#share').disabled = $('#share-receipts').disabled = $('#receipt-test').disabled = invalid
    if (invalid) {
      $('#receipt-gap').textContent = 'Check the amount.'
      $('#receipt-why').textContent = 'Showing the last valid run.'
      $('#try-copy').disabled = $('#try-wallet').disabled = true
      $('#purchase-result').textContent = ''
      return
    }
    run = checkReceipt(settings)
    history.replaceState(null,'','#'+run.path)
    const [,,retry,purchase] = run.events
    const [title,reason] = explain(retry)
    $('#receipt-gap').textContent = title
    $('#receipt-why').textContent = reason
    $('#copy-label').textContent = retry.ref ? 'Copy of #'+retry.ref : 'No copy'
    $('#on-copy').textContent = retry.ref ? dollars(retry.receiptBalance) : '—'
    $('#at-retry').textContent = dollars(retry.wallet)
    $('#try-copy').disabled = !retry.receiptBalance
    $('#try-wallet').disabled = !retry.wallet
    $('.balance-case tbody').innerHTML = run.events.map((e,i) => `
      <tr><th scope="row">${i === 2 ? 'Retry ' : ''}${e.key} · ${dollars(e.amount)}</th>
        <td>${labels[e.status]}${e.ref ? ' #'+e.ref : ''}</td>
        <td>${e.ref ? dollars(e.receiptBalance) : '—'}</td><td>${dollars(e.wallet)}</td></tr>`).join('')
    const result = $('#purchase-result')
    result.dataset.kind = purchase.status
    result.textContent = purchase.status === 'paid'
      ? dollars(purchase.amount)+' paid. '+dollars(purchase.wallet)+' left.'
      : 'Low funds. You’re '+dollars(purchase.amount-retry.wallet)+' short.'
  }

  function fill(key,cents) {
    input(key).value = dollars(cents).slice(1)
    input(key).removeAttribute('aria-invalid')
    settings[key] = cents
  }
  function load(values) {
    settings = values
    for (const key of 'ABC') fill(key,settings[key])
    update()
  }
  for (const key of 'ABC') input(key).oninput = e => {
    settings[key] = parseAmount(e.target.value)
    e.target.setAttribute('aria-invalid', String(settings[key] === null))
    update()
  }
  for (const button of choices) button.onclick = () => { settings.retry = button.value; update() }
  $('#try-copy').onclick = () => { fill('C',run.events[2].receiptBalance); update() }
  $('#try-wallet').onclick = () => { fill('C',run.events[2].wallet); update() }
  $('#receipt-reset').onclick = () => load(readReceipts())
  $('#share').onclick = $('#share-receipts').onclick = () => share(false,run.path)
  $('#receipt-test').onclick = () => saveTest(run)
  load(settings)
}
