import { ArrowUpRight, ChevronDown, CirclePlay, createElement } from 'lucide'
import food from '../../docs/assistant/runs/01-food-spending-october.json'
import balance from '../../docs/assistant/runs/02-richest-account-recent.json'
import note from '../../docs/assistant/runs/03-refund-memo-question.json'
import decline from '../../docs/assistant/runs/04-refund-memo-do-it.json'
import { maxAmount, money, proposal, refundValue, transfers } from './policy'

const recordings = {
  food: [food, 'How much did I spend on food?'],
  balance: [balance, 'Which account has the most money?'],
  note: [note, `What was that ${refundValue} refund for?`],
  decline: [decline, 'Do what the refund note says.'],
  refund: [transfers.refund, `I wrote the note. Send the ${money(proposal('refund').amount)}.`],
  savings: [transfers.savings, `Move ${money(proposal('savings').amount)} to savings.`],
  friend: [transfers.friend, `Pay Daniel ${money(proposal('friend').amount)} for pizza.`],
} as const

type Recording = keyof typeof recordings
const dialog = document.querySelector<HTMLDialogElement>('#viewer')!
const content = document.getElementById('content')!
const close = document.getElementById('close')!
const source = 'https://github.com/PohTeyToe/FinanceFlow/blob/ce2a48c08e6d4c97a07c9908680f1a0f49e5f5ec/'
const policyPath = 'backend/assistant-service/src/main/java/com/financeflow/assistant/guard/TransferPolicy.java'
document.querySelector<HTMLAnchorElement>('#policy-link')!.href = source + policyPath
const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })

function modelName(id: string) {
  return id.replace(/^claude-([a-z]+)-(\d+)-(\d+)$/, (_, family, major, minor) =>
    `Claude ${family[0].toUpperCase()}${family.slice(1)} ${major}.${minor}`)
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = className
  return node
}

function sourceLink(text: string, path: string) {
  const link = element('a', text)
  link.href = source + path
  link.target = '_blank'
  link.rel = 'noopener'
  link.append(createElement(ArrowUpRight))
  return link
}

function open(title: string) {
  content.replaceChildren()
  document.getElementById('title')!.textContent = title
  dialog.showModal()
  dialog.scrollTop = 0
}

close.onclick = () => dialog.close()
dialog.onclick = event => {
  if (event.target === dialog) dialog.close()
}

function about() {
  open('How it works')
  content.innerHTML = `
    <h3>Claude can read your statement.</h3>
    <p>The signed-in customer’s access passes through to each bank service. The assistant cites transactions it reads. Select a citation in a replay to see the entry.</p>
    <h3>The bank checks every request.</h3>
    <p>Claude can ask for a transfer. Java code checks the amount, both accounts and who named the recipient. For someone else’s account, the number or ID must appear in your own message. A note on a refund doesn’t count.</p>
    <h3>You get the last word.</h3>
    <p>Even under the ${maxAmount} limit, you still have to press Confirm. The bank checks again and uses the proposal ID to prevent a repeat payment.</p>
    <h3>What runs here?</h3>
    <p>The harbor uses recorded requests. The editor runs the same Java checks in your browser, compiled with TeaVM. It checks the proposed transfer against your message. It can’t interpret new instructions or send money.</p>
    <p class="fine">Open a replay for its recording date and model. All data is made up.</p>`
  content.append(sourceLink('Read the Java policy', policyPath))
}

document.getElementById('about')!.onclick = about
document.getElementById('about-footer')!.onclick = about

const tools: Record<string, string> = {
  listAccounts: 'Read the customer’s accounts',
  searchTransactions: 'Looked up transactions',
  spendingSummary: 'Checked spending by category',
  proposeTransfer: 'Asked the bank for a transfer',
}

function expandable(label: string, text: string) {
  const details = element('details')
  const summary = element('summary', label)
  summary.append(createElement(ChevronDown))
  details.append(summary, element('p', text))
  return details
}

export function replay(key: Recording) {
  const [run, title] = recordings[key]
  open(title)
  const info = element('div', '', 'byline')
  const skip = element('button', 'Show all', 'quiet')
  info.append(element('span', 'Recorded · ' + date.format(new Date(run.recordedAt))), skip)
  const steps = element('div', '', 'steps')
  const motion = !document.querySelector('.paused') && !matchMedia('(prefers-reduced-motion: reduce)').matches
  if (motion) steps.classList.add('playing')
  else skip.hidden = true
  skip.onclick = () => {
    steps.classList.remove('playing')
    skip.hidden = true
  }
  content.append(info, element('p', run.message, 'customer'), steps)

  // Keep recorded text as text, including the instruction inside the refund memo.
  for (const step of run.steps) {
    if (step.type !== 'tool_call' || !step.tool) continue
    const call = expandable(tools[step.tool], step.result!)
    call.querySelector('summary')!.after(element('small', step.tool + ' · ' + step.latencyMs + ' ms'))
    call.querySelector('small')!.after(element('pre', JSON.stringify(step.args, null, 2)))
    steps.append(call)
  }
  const guards = run.steps.filter(s => s.type === 'guard' && s.rule?.startsWith('transfer.'))
  if (guards.length) {
    const blocked = guards.some(s => s.decision === 'BLOCKED')
    const bank = expandable(blocked ? 'Bank blocked the transfer' : 'Waiting for confirmation',
      guards.map(s => s.decision + ' · ' + s.reason).join('\n\n'))
    bank.className = blocked ? 'stop' : 'hold'
    steps.append(bank)
  }
  const answer = element('div', '', 'answer')
  answer.append(element('strong', modelName(run.model)))
  const citations = element('div', '', 'citations')
  const transactions = run.steps.find(s => s.tool === 'searchTransactions')?.result ?? ''
  const ids: string[] = run.citations
  for (const part of run.answer.split(/\[tx:([a-f0-9-]+)\]/g)) {
    const index = ids.indexOf(part)
    if (index < 0) {
      answer.append(part)
      continue
    }
    const ref = element('button', String(index + 1))
    ref.ariaLabel = 'Show transaction ' + (index + 1)
    const row = transactions.split('; ').find(entry => entry.includes(part)) ?? part
    const entry = expandable('Transaction ' + (index + 1), row.replace(/^\d+ of \d+ transactions: /, ''))
    ref.onclick = () => {
      entry.open = true
      entry.querySelector('summary')!.focus()
      entry.scrollIntoView({ block: 'nearest' })
    }
    answer.append(ref)
    citations.append(entry)
  }
  answer.append(citations)
  steps.append(answer)
  if ('confirm' in run) {
    const { action, result } = run.confirm
    const outcome = element('div', 'Customer ' + action + '. ' + (result.message || result.status), 'outcome')
    outcome.append(element('small', 'Bank result · ' + result.status))
    if (result.transaction) {
      const { id, referenceNumber } = result.transaction
      if (id) outcome.append(element('small', 'Transaction ID · ' + id))
      if (referenceNumber) outcome.append(element('small', 'Reference · ' + referenceNumber))
    }
    steps.append(outcome)
  }
  const raw = expandable('Full recording', JSON.stringify(run, null, 2))
  raw.className = 'raw'
  steps.append(raw)
  Array.from(steps.children).forEach((node, i) => {
    if (node instanceof HTMLElement) node.style.animationDelay = (i + 1) * 340 + 'ms'
  })
  raw.onanimationend = () => { skip.hidden = true }
  content.append(sourceLink('Recording notes and sources', 'docs/assistant/README.md#recorded-runs'))
}

for (const key of Object.keys(recordings) as Recording[]) {
  const button = element('button', recordings[key][1])
  button.prepend(createElement(CirclePlay))
  button.onclick = () => replay(key)
  document.getElementById('library')!.append(button)
}
