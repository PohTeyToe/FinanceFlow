import './wallets.css'
import { dollars, labels, parseAmount, OPENING } from './tape.js'
import { readWallets, twoWallets } from './wallets.js'

const $ = selector => document.querySelector(selector)

function explain({ paid, events }, { after, reuse, amount, funding }) {
  if (events[after].status === 'short') return 'Sam can’t cover that transfer. Jo’s wallet stays empty.'
  if (after === 3) return 'The money arrived after all three tries. A failed payment won’t restart on its own.'
  if (funding < amount) return 'Even after Sam pays, Jo doesn’t have enough for one payment.'
  if (reuse && after) return 'The bank said no to key A before Sam paid, and that answer is final. Jo needs a new key to pay now.'
  if (paid > 1) return 'Without a key, each try can pay again until Jo runs low.'
  if (!reuse) return 'Jo paid once. With no key, only timing and the balance limit repeat payments.'
  return 'The money arrived first. Both retries return Jo’s original receipt.'
}

function ledger({ events }) {
  let attempt = 0
  return events.map(({ from, status, ref, wallet, till }) => `
    <tr class="${from === 'Sam' ? 'incoming' : ''}">
      <th scope="row">${from === 'Sam' ? 'Sam → Jo' : 'Jo · try '+(++attempt)}</th>
      <td>${labels[status]}${ref ? ' #'+ref : ''}</td>
      <td>${dollars(till)}</td><td>${dollars(wallet)}</td>
    </tr>`).join('')
}

export function renderWallets(code, { share, saveTest, java }) {
  const settings = readWallets(code)
  let run
  const field = (id,label) => `<div class="line field"><label for="w-${id}">${label}</label>
    <span class="money">$<input id="w-${id}" inputmode="decimal" autocomplete="off"
      aria-describedby="wallet-error" value="${dollars(settings[id]).slice(1)}"></span></div>`
  $('#wallets-stage').innerHTML = `
    <section>
      <div class="eyebrow">Two wallets · Three tries</div>
      <div aria-live="polite" aria-atomic="true">
        <h1 id="jo-paid"></h1>
        <p id="wallet-reason"></p>
      </div>
      <div class="wallet-board">
        <div class="balances">
          <div>Jo <strong></strong></div><div>Sam <strong></strong></div>
        </div>
        <table aria-label="Balances after each request">
          <thead><tr><th>Request</th><th>Receipt</th><th>Jo</th><th>Sam</th></tr></thead>
          <tbody></tbody>
        </table>
      </div>
      <p class="wallet-start">Jo starts at $0. Sam starts at ${dollars(OPENING)}. Sam’s key A is separate from Jo’s.
        In FinanceFlow’s app, paying again after a no starts a new payment with a new key.</p>
      <a class="next-experiment" href="#closed">What if Sam closes the account before Jo retries? →</a>
    </section>
    <div class="paper-shadow">
      <section class="paper" aria-label="Payment settings">
        <div class="ticket-header"><h2>Change the timing</h2><button id="wallet-reset">Reset</button></div>
        <div class="field">
          <p id="when">Sam sends money after…</p>
          <div role="group" aria-labelledby="when" class="keys" id="timing">
            ${['0 tries','1 try','2 tries','3 tries'].map((label,i) => `<button value="${i}">${label}</button>`).join('')}
          </div>
        </div>
        ${field('funding','Sam → Jo · once')}
        ${field('amount','Jo → Sam · per try')}
        <p id="wallet-error" class="error" hidden>Enter $0.01 to $999.99 with up to two decimals.</p>
        <div class="line retry">
          <label for="jo-key">Use key A for Jo’s tries</label>
          <button class="switch" id="jo-key" role="switch" aria-label="Use key A for Jo’s tries"></button>
        </div>
        <button id="share-wallets" class="primary">Share this run <span>↗</span></button>
        <div class="buttons"><a href="${java}" target="_blank" rel="noopener">Java transfers ↗</a>
          <button id="wallet-test">Save JUnit test ↓</button></div>
        <div class="paper-note">Fictional accounts · Local replay</div>
      </section>
    </div>`

  const times = [...$('#timing').children]
  function update() {
    for (const b of times) b.ariaPressed = String(+b.value === settings.after)
    $('#jo-key').ariaChecked = String(settings.reuse)
    const invalid = settings.amount === null || settings.funding === null
    $('#wallet-error').hidden = !invalid
    $('#share').disabled = $('#share-wallets').disabled = $('#wallet-test').disabled = invalid
    if (invalid) {
      $('#jo-paid').textContent = 'Check the amount.'
      $('#wallet-reason').textContent = 'Showing the last valid run.'
      return
    }
    run = twoWallets(settings)
    history.replaceState(null,'','#'+run.path)
    $('#jo-paid').textContent = 'Jo paid '+dollars(run.total)+'.'
    $('#wallet-reason').textContent = explain(run,settings)
    const last = run.events.at(-1)
    $('.balances div:first-child strong').textContent = dollars(last.till)
    $('.balances div:last-child strong').textContent = dollars(last.wallet)
    $('.wallet-board tbody').innerHTML = ledger(run)
  }
  for (const b of times) b.onclick = () => { settings.after = +b.value; update() }
  for (const id of ['amount','funding']) {
    const input = $('#w-'+id)
    input.oninput = () => {
      settings[id] = parseAmount(input.value)
      input.setAttribute('aria-invalid', String(settings[id] === null))
      update()
    }
  }
  $('#jo-key').onclick = () => { settings.reuse = !settings.reuse; update() }
  $('#wallet-reset').onclick = () => {
    Object.assign(settings, readWallets())
    for (const id of ['amount','funding']) {
      $('#w-'+id).value = dollars(settings[id]).slice(1)
      $('#w-'+id).removeAttribute('aria-invalid')
    }
    update()
  }
  $('#share').onclick = $('#share-wallets').onclick = () => share(false,run.path)
  $('#wallet-test').onclick = () => saveTest(run)
  update()
}
