import './spending.css'
import { dollars, MAX_TRIES, OPENING, parseAmount } from './tape.js'
import { readSpending, trackSpending } from './spending.js'
import monthly from '../engine/target/monthly.json' with { type:'json' }
import source from '../engine/target/source.json' with { type:'json' }

const $ = selector => document.querySelector(selector)
const parts = ['Checking','Savings','Cafe']

function receipt(event, events) {
  const { status, key, ref, to, wallet, amount } = event
  if (status === 'short') return 'Low funds · '+dollars(wallet)+' available'
  if (status === 'conflict') {
    const first = events.find(e => e.key === key)
    return `Conflict · ${key} ${first.ref ? 'already sent' : 'was refused for'} ${dollars(first.amount)} to ${first.to}`
  }
  if (status === 'refused') return `Still no · ${key} was refused the first time`
  if (status === 'repeat') return `Copy #${ref} · no new debit`
  return `#${ref} · ${dollars(amount)} ${to === 'Savings' ? 'moved between your accounts' : 'spent at the Cafe'}`
}

function request({amount,key},i) {
  return `<div class="spend-row" role="group" aria-label="Request ${i+1}">
    <div class="spend-fields">
      <span class="money">$<input aria-label="Amount ${i+1}" inputmode="decimal" autocomplete="off" value="${amount === null ? '' : dollars(amount).slice(1)}"></span>
      <select aria-label="Retry key ${i+1}">${['A','B','C','_'].map(k =>
        `<option value="${k}" ${key === k ? 'selected' : ''}>${k === '_' ? 'Off' : k}</option>`).join('')}</select>
      <div class="keys">${['Savings','Cafe'].map(to => `<button value="${to}">${to}</button>`).join('')}</div>
    </div>
    <p class="micro"></p>
  </div>`
}

export function renderSpending(code, recipients, { share, saveTest, java }) {
  let tape = readSpending(code,recipients)
  let run
  const stage = $('#spending-stage')
  const query = 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+'/'+monthly.repository
  stage.innerHTML = `
    <section class="statement">
      <div class="eyebrow">Spending · ${dollars(OPENING)} start</div>
      <div aria-live="polite" aria-atomic="true">
        <h1 id="spent"></h1>
        <p id="spend-reason"></p>
      </div>
      <div class="register">
        <div class="scale micro" aria-hidden="true"><span>$0</span><span>${dollars(OPENING/2)}</span><span>${dollars(OPENING)}</span></div>
        <div class="ruler" aria-hidden="true"><i></i><i></i><i></i></div>
        <div class="buckets">${parts.map(name => `<div>${name}<strong></strong></div>`).join('')}</div>
        <div class="line"><span>Still yours</span><strong id="owned"></strong></div>
      </div>
      <p class="spend-tip">${dollars(OPENING)} starts in Checking. Switch a recipient to see how much stays yours.</p>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Transfer requests">
        <div class="ticket-header"><h2>From Checking</h2><button id="sample">Try example</button></div>
        <div class="spend-fields micro"><span>Amount</span><span>Key</span><span>Send to</span></div>
        <div id="spend-requests"></div>
        <div class="buttons"><button id="undo-request">− Last</button><button id="add-request">+ Request</button></div>
        <button class="primary" id="share-statement">Share statement <span>↗</span></button>
        <div class="buttons"><a href="${query}" target="_blank" rel="noopener">Analytics SQL ↗</a><button id="spending-test">Save JUnit test ↓</button></div>
        <div class="paper-note">Fictional accounts · <a href="${java}" target="_blank" rel="noopener">Java transfers</a></div>
      </section>
    </div>`

  const rows = $('#spend-requests')
  function update() {
    const invalid = tape.some(r => r.amount === null)
    for (const id of ['share','share-statement','spending-test']) $('#'+id).disabled = invalid
    $('#add-request').disabled = invalid || tape.length === MAX_TRIES
    $('#undo-request').disabled = tape.length === 1
    if (!invalid) {
      run = trackSpending(tape)
      history.replaceState(null,'','#'+run.path)
    }
    for (const [i,row] of [...rows.children].entries()) {
      const bad = tape[i].amount === null
      row.querySelector('input').setAttribute('aria-invalid', String(bad))
      for (const b of row.querySelectorAll('button')) b.ariaPressed = String(tape[i].to === b.value)
      const result = row.querySelector('p')
      result.dataset.kind = invalid ? 'short' : run.events[i].status
      result.textContent = bad ? 'Enter $0.01 to $999.99 with up to two decimals.' :
        invalid ? '' : receipt(run.events[i], run.events)
    }
    $('#spent').textContent = invalid ? 'Check the amount.' : dollars(run.spent)+' spent.'
    $('#spend-reason').textContent = invalid ? 'The balances show the last valid run.' :
      run.savings ? `${dollars(OPENING-run.wallet)} left Checking. The ${dollars(run.savings)} you moved to Savings is still yours.` :
      run.spent ? 'Every dollar that left Checking went to the Cafe.' : 'No transfer went through.'
    $('#owned').textContent = dollars(run.wallet+run.savings)
    const amounts = [run.wallet,run.savings,run.spent]
    stage.querySelectorAll('.buckets strong').forEach((el,i) => { el.textContent = dollars(amounts[i]) })
    stage.querySelectorAll('.ruler i').forEach((el,i) => { el.style.width = amounts[i]/OPENING*100+'%' })
  }
  function renderRows() {
    rows.innerHTML = tape.map(request).join('')
    for (const [i,row] of [...rows.children].entries()) {
      row.querySelector('input').oninput = e => { tape[i].amount = parseAmount(e.target.value); update() }
      row.querySelector('select').onchange = e => { tape[i].key = e.target.value; update() }
      for (const b of row.querySelectorAll('button')) b.onclick = () => { tape[i].to = b.value; update() }
    }
    update()
  }
  $('#sample').onclick = () => { tape = readSpending(); renderRows() }
  $('#undo-request').onclick = () => { tape.pop(); renderRows() }
  $('#add-request').onclick = () => {
    tape.push({...tape.at(-1)})
    renderRows()
    rows.lastElementChild.querySelector('input').select()
  }
  $('#share').onclick = $('#share-statement').onclick = () => share(false,run.path)
  $('#spending-test').onclick = () => saveTest(run)
  renderRows()
}
