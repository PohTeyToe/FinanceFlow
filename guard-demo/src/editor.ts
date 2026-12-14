import { Check, CircleCheck, CircleX, X, createElement } from 'lucide'
import type { GuardDecision, TransferResult } from '@financeflow/transfer-guard'
import { money, proposal, type Scenario } from './policy'

const amount = document.querySelector<HTMLInputElement>('#amount')!
const recipient = document.querySelector<HTMLSelectElement>('#recipient')!
const message = document.querySelector<HTMLTextAreaElement>('#message')!
const result = document.getElementById('result')!
const reason = document.getElementById('reason')!
const rules = document.getElementById('rules')!
const insert = document.querySelector<HTMLButtonElement>('#insert')!
const checks = document.getElementById('checks')!
const slip = document.querySelector<HTMLElement>('.slip')!
const selected = () => proposal(recipient.value as Scenario)

function displayReason({ rule, reason }: GuardDecision) {
  return rule === 'transfer.amount' ? reason.replace(/\d+(?:\.\d+)?/g, money) : reason
}

function explain({ allowed, decisions }: TransferResult, own: boolean) {
  if (allowed) {
    const why = own ? 'Both accounts are yours.' : 'You named the account in your message.'
    return why + ' You still have to press Confirm to move money.'
  }
  const first = decisions.find(d => d.decision === 'BLOCKED')!
  if (first.rule === 'transfer.destination-provenance') {
    return 'Type the recipient’s account number or ID in your message. A name or a note alone won’t do.'
  }
  return displayReason(first)
}

function update() {
  const transfer = selected()
  document.getElementById('number')!.textContent = transfer.accountNumber
  insert.hidden = recipient.value === 'savings'
  insert.disabled = message.value.trimEnd().length + transfer.accountNumber.length + 1 > message.maxLength
  let verdict: TransferResult
  try {
    verdict = transfer.check(message.value, amount.value)
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    slip.dataset.result = 'invalid'
    result.textContent = 'Check the amount'
    reason.textContent = 'Enter a number like 250 or 12.50.'
    document.getElementById('stamp')!.replaceChildren()
    checks.hidden = true
    return
  }
  const { allowed, decisions } = verdict
  insert.disabled ||= decisions.some(d => d.rule === 'transfer.destination-provenance' && d.decision === 'ALLOWED')
  slip.dataset.result = allowed ? 'ready' : 'blocked'
  document.getElementById('stamp')!.replaceChildren(createElement(allowed ? CircleCheck : CircleX))
  result.textContent = allowed ? 'Ready to confirm' : 'Blocked'
  reason.textContent = explain(verdict, transfer.own)
  checks.hidden = false
  rules.replaceChildren(...decisions.map(check => {
    const row = document.createElement('li')
    const label = document.createElement('strong')
    const pass = check.decision === 'ALLOWED'
    row.dataset.pass = String(pass)
    label.append(createElement(pass ? Check : X), check.rule)
    row.append(label, displayReason(check))
    return row
  }))
}

function choose() {
  amount.value = String(Number(selected().amount))
  message.value = {
    refund: message.defaultValue,
    savings: 'Move it to my savings for the trip.',
    friend: 'Send it to Daniel for pizza.',
  }[recipient.value as Scenario]
  update()
}

insert.onclick = () => {
  const number = selected().accountNumber
  message.value = [message.value.trimEnd(), number].filter(Boolean).join(' ')
  update()
}
document.getElementById('reset')!.onclick = () => {
  recipient.value = 'refund'
  choose()
}
recipient.onchange = choose
amount.oninput = message.oninput = update
choose()
