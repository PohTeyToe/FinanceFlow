import './retry.css'
import { compare, readRetry } from './retry.js'
import { dollars, OPENING, parseAmount } from './tape.js'

const $ = selector => document.querySelector(selector)
const names = { from:'From', to:'To', note:'Note', key:'Retry key' }
function choices(field, options) {
  return `<div class="line" role="group" aria-label="${names[field]}">
    ${names[field]}<div class="keys">${options.map(value =>
      `<button data-field="${field}" value="${value}">${value}</button>`).join('')}</div></div>`
}

function explain(first, last) {
  switch (last.status) {
    case 'repeat': return last.note !== last.receiptNote
      ? `You asked for “${last.note}”. Java ignores the note on a retry, so receipt #${last.ref} still says “${last.receiptNote}”.`
      : 'Same key, accounts and amount. Java returns the first receipt without charging again.'
    case 'conflict': {
      const changed = ['from','to','amount'].filter(k => first[k] !== last[k])
        .map(k => ({from:'source',to:'recipient',amount:'amount'})[k])
      const fields = new Intl.ListFormat('en').format(changed)
      return `You changed the ${fields} but reused key A. Only the first payment went through.`
    }
    case 'short': return `Key B starts a new payment. ${last.from} has only ${dollars(last.from==='Savings' ? last.savings : last.wallet)} left.`
    case 'paid': return `Key B starts a new payment. Both charges stand, even if the details match.`
  }
}

export function renderRetry(code, { show, share, saveTest, java }) {
  const [first, retry] = readRetry(code)
  const stage = $('#retry-stage')
  stage.innerHTML = `
    <section class="retry-readout">
      <div class="eyebrow">Edit a retry · Two requests</div>
      <div aria-live="polite" aria-atomic="true">
        <h1 id="retry-title"></h1>
        <p id="retry-reason"></p>
      </div>
      <div class="stubs">
        <section><div class="micro">First payment · A</div>
          <strong>${dollars(first.amount)}</strong><b>Checking → Cafe</b><span>#1 · Lunch</span></section>
        <section id="retry-stub"><div class="micro" id="retry-label"></div>
          <strong id="retry-paid"></strong><b id="retry-route"></b><span id="retry-ref"></span></section>
      </div>
      <div class="line retry-sum"><span id="retry-total"></span><button id="balances">Balances ↗</button></div>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Second request">
        <div class="ticket-header"><h2>Second request</h2><span class="barcode"></span></div>
        ${choices('note',['Lunch','Dinner'])}
        ${choices('from',['Checking','Savings'])}
        ${choices('to',['Cafe','Market'])}
        <div class="line"><label for="retry-amount">Amount</label>
          <div class="keys"><span class="money">$<input id="retry-amount" inputmode="decimal" autocomplete="off" aria-describedby="retry-error"></span>
          <button id="penny">+1¢</button></div></div>
        <p id="retry-error" class="error" role="alert" hidden>Enter $0.01 to $999.99 with at most two decimal places.</p>
        ${choices('key',['A','B'])}
        <button class="primary" id="share-retry">Share this retry <span>↗</span></button>
        <div class="buttons"><button id="reset-retry">Match first request</button><button id="retry-test">Save JUnit test ↓</button></div>
        <div class="paper-note">Fictional accounts · <a href="${java}" target="_blank" rel="noopener">Java source</a></div>
      </section>
    </div>`
  const amount = $('#retry-amount')
  const buttons = stage.querySelectorAll('button[data-field]')
  let run
  function update() {
    for (const b of buttons) b.ariaPressed = String(retry[b.dataset.field] === b.value)
    retry.amount = parseAmount(amount.value)
    const invalid = retry.amount === null
    amount.setAttribute('aria-invalid',String(invalid))
    $('#retry-error').hidden = !invalid
    $('#penny').disabled = invalid || retry.amount === 99999
    for (const id of ['share','share-retry','retry-test','balances']) $('#'+id).disabled = invalid
    if (invalid) {
      $('#retry-title').textContent = 'Check the amount.'
      $('#retry-reason').textContent = 'The receipts below show the last valid pair of requests.'
      return
    }
    run = compare(first,retry)
    const last = run.events[1]
    history.replaceState(null,'','#'+run.path)
    $('#retry-title').textContent = {repeat:'Same receipt.', conflict:'Key conflict.', paid:'Paid twice.', short:'Low funds.'}[last.status]
    $('#retry-reason').textContent = explain(first,last)
    $('#retry-stub').dataset.result = last.status
    $('#retry-label').textContent = 'Retry · '+retry.key
    $('#retry-paid').textContent = dollars(run.total-first.amount)
    $('#retry-route').textContent = last.status==='paid' ? last.from+' → '+last.to : 'No new debit'
    $('#retry-ref').textContent = last.ref ? (last.status==='repeat' ? 'Copy ' : '')+'#'+last.ref+' · '+last.receiptNote : 'No receipt'
    $('#retry-total').textContent = dollars(run.total)+' paid · '+last.rows+' ledger entries'
  }
  function setAmount(cents) {
    amount.value = dollars(cents).slice(1)
    update()
  }
  for (const b of buttons) b.onclick = () => {
    retry[b.dataset.field] = b.value
    update()
  }
  amount.oninput = update
  $('#penny').onclick = () => setAmount(retry.amount+1)
  $('#reset-retry').onclick = () => { Object.assign(retry,first); setAmount(first.amount) }
  $('#share').onclick = $('#share-retry').onclick = () => share(false,run.path)
  $('#retry-test').onclick = () => saveTest(run)
  $('#balances').onclick = () => {
    const [a,b] = run.events
    show('Account balances',`<table class="retry-table">
      <thead><tr><th>Account</th><th>Start</th><th>First</th><th>Retry</th></tr></thead>
      <tbody>${[['Checking','wallet',OPENING],['Savings','savings',OPENING],['Cafe','till',0],['Market','market',0]]
        .map(([name,field,start]) => `<tr><th>${name}</th><td>${dollars(start)}</td>
          <td>${dollars(a[field])}</td><td>${dollars(b[field])}</td></tr>`).join('')}</tbody></table>
      <p class="description">Each edit runs both requests again in memory. A payment adds a debit and a credit. A copy or refusal adds neither.</p>`)
  }
  setAmount(retry.amount)
}
