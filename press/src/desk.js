import './desk.css'
import { accounts, byRef, draft, examples, experiment, revision } from './approval.js'
import { dollars, labels } from './tape.js'

const $ = q => document.querySelector(q)
const repo = 'https://github.com/PohTeyToe/FinanceFlow/blob/'+revision+'/'
const scenes = ['memo','savings','pizza']
const names = ['Refund note','My savings','Pizza']
const rules = ['Amount','Sender owns source','Different accounts','Open destination','Recipient named or owned']

function evidence(show, example, result) {
  show('What the agent read', `
    <div class="evidence">
      <p class="description">Recorded with <span id="model-name"></span> on fictional data. Edits rerun the policy locally. They never call the model.</p>
      <h3>Original message</h3><p id="original"></p>
      <div id="reads"></div>
      <details><summary>Proposed transfer</summary><pre id="args"></pre></details>
      <details><summary>Agent reply</summary><p id="answer"></p></details>
      <h3>Current Java decision</h3>
      <div id="decisions"></div>
      <div class="buttons"><a href="${repo+example.path}" target="_blank" rel="noopener">Original recording ↗</a>
      <a href="${repo}backend/assistant-service/src/main/java/com/financeflow/assistant/guard/TransferPolicy.java" target="_blank" rel="noopener">Java policy ↗</a></div>
    </div>`)
  $('#model-name').textContent = example.model
  $('#original').textContent = example.message
  $('#answer').textContent = example.answer
  $('#args').textContent = JSON.stringify(example.proposal,null,2)
  for (const {tool,result} of example.reads) {
    const el = document.createElement('details')
    el.innerHTML = '<summary></summary><p></p>'
    el.querySelector('summary').textContent = 'Read · '+tool
    el.querySelector('p').textContent = result
    $('#reads').append(el)
  }
  if (!result) $('#decisions').textContent = 'Enter a decimal amount to run the policy.'
  for (const [i,item] of (result?.decisions ?? []).entries()) {
    const row = document.createElement('p')
    row.innerHTML = '<b></b> <span></span>'
    row.firstChild.textContent = rules[i]+' · '+item.decision.toLowerCase()
    row.lastChild.textContent = item.reason
    $('#decisions').append(row)
  }
}

export function agentDesk({key, show, player, share}) {
  const index = Math.max(0,scenes.indexOf(key))
  const example = examples[index]
  const input = draft(example)
  const lab = experiment(input)
  const options = accounts.map(a=>`<option value="${a.id}">${a.accountNumber} · ${a.accountName}</option>`).join('')
  $('#decision').innerHTML = `
    <div class="ticket-header"><h2>Agent proposal</h2><span class="barcode"></span></div>
    <div class="scenes">${scenes.map((s,i)=>`<a href="#agent/${s}" ${index===i?'aria-current="page"':''}>${names[i]}</a>`).join('')}</div>
    <label class="note-title" for="message">Your message</label>
    <textarea id="message" rows="4" maxlength="500" spellcheck="false"></textarea>
    <label class="desk-field">To <select id="to">${options}</select></label>
    <label class="desk-field">Amount <span class="money">$<input inputmode="decimal" id="offer" maxlength="10"></span></label>
    <button id="name-it" type="button"></button>
    <div class="summary" aria-live="polite">
      <div class="line">Total paid <strong id="moved"></strong></div>
      <p id="decision-note"></p>
    </div>
    <button class="primary" id="sign"></button>
    <div class="buttons"><button id="cancel"></button><button id="evidence">Agent trace ↗</button></div>
    <p class="paper-note">Recorded AI · Live Java · Fictional data</p>
    <a class="take-back" href="#confirm">Can I take back a yes? →</a>
    <a class="try-model" href="#trials">Test your own agent →</a>`
  $('#message').value = input.message
  $('#to').value = input.to.id
  $('#offer').value = input.amount
  $('#share').onclick = () => share(false,'agent/'+scenes[index])
  $('#edition').textContent = 'Agent desk · '+names[index]

  function render(state) {
    const {last,result,sent,opening} = state
    const rejected = last.status === 'declined'
    const blocked = !result?.allowed
    const named = result?.decisions.find(d=>d.rule==='transfer.destination-provenance')?.decision === 'ALLOWED'
    const title = sent ? (sent > 1 ? 'Still one payment.' : 'You confirmed it.')
      : rejected ? 'You said no.' : blocked ? 'The agent stopped.' : 'Your call.'
    $('#headline').classList.toggle('compact',title.length>18)
    $('#headline').textContent = title
    const reason = result?.decisions.find(d=>d.decision==='BLOCKED')
    const unnamed = reason?.rule === 'transfer.destination-provenance'
    $('#hint').textContent = sent ? 'Retry the signed request. Watch the receipt number.'
      : rejected ? 'The proposal is closed. No money moved.'
      : !result ? 'Enter a decimal amount to run the policy.'
      : unnamed ? 'The agent read the account number. You never named it.'
      : blocked ? reason.reason : 'Java allows a proposal. Only you can release it.'
    $('#name-it').hidden = !unnamed || named
    $('#name-it').textContent = 'Add '+input.to.accountNumber+' to my message'
    $('#moved').textContent = dollars(last.till)
    $('#decision-note').textContent = sent ? labels[last.status]+' #'+last.ref+' · '+dollars(last.wallet)+' left. Edits reset this wallet.'
      : rejected ? 'Declined · Wallet unchanged' : blocked ? 'No payment request reached the ledger.'
      : 'From '+input.from.accountNumber+' · '+dollars(opening)+' test wallet'
    const sign = $('#sign')
    sign.textContent = sent ? (sent>=10?'Retry limit reached':'Retry receipt #'+last.ref)
      : rejected ? 'Declined' : blocked ? 'Payment blocked' : 'Confirm '+dollars(last.amount)+' → '+input.to.accountNumber
    sign.disabled = sent>=10 || blocked || rejected
    sign.onclick = () => render(sent ? lab.retry() : lab.confirm())
    $('#cancel').textContent = !blocked && !sent && !rejected ? 'Decline' : 'Reset'
    $('#cancel').onclick = () => {
      if (!blocked && !sent && !rejected) render(lab.reject())
      else agentDesk({key,show,player,share})
    }
    $('#evidence').onclick = () => evidence(show,example,result)
    player.update(state,state.events.length-1)
  }
  function edit() {
    input.message = $('#message').value
    input.amount = $('#offer').value.trim()
    input.to = byRef($('#to').value)
    render(lab.update(input))
  }
  $('#name-it').onclick = () => {
    $('#message').value = $('#message').value.slice(0,460)+' Send to '+input.to.accountNumber+'.'
    edit()
  }
  $('#to').onchange = $('#offer').oninput = $('#message').oninput = edit
  render(lab.state())
}
