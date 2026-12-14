import {
  ArrowDownRight, ArrowUpRight, ChevronDown, CirclePlay, Landmark, Pause, PiggyBank, Play,
  Plus, ReceiptText, RotateCcw, UserRound, X, createElement, createIcons,
} from 'lucide'
import harbor from './harbor.svg?raw'
import { replay } from './replay'
import './editor'
import { money, proposal, transfers, type Scenario } from './policy'

createIcons({ icons: {
  ArrowDownRight, ArrowUpRight, ChevronDown, CirclePlay, Landmark, Pause, PiggyBank,
  Plus, ReceiptText, RotateCcw, UserRound, X,
}, attrs: { 'aria-hidden': 'true' } })

const hero = document.querySelector<HTMLElement>('.hero')!
const scene = document.getElementById('scene')!
const motion = document.getElementById('motion')!
const action = document.getElementById('action')!
const choices = document.querySelectorAll<HTMLButtonElement>('[data-case]')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let scenario: Scenario = 'refund'

function setPaused(paused: boolean) {
  hero.classList.toggle('paused', paused)
  motion.setAttribute('aria-label', paused ? 'Play animation' : 'Pause animation')
  motion.replaceChildren(createElement(paused ? Play : Pause))
}

motion.onclick = () => setPaused(!hero.classList.contains('paused'))
reduced.onchange = () => setPaused(reduced.matches)
setPaused(reduced.matches)

function showTransfer(selected: Scenario, completed = false) {
  scenario = selected
  choices.forEach(choice => choice.setAttribute('aria-pressed', String(choice.dataset.case === selected)))
  const transfer = proposal(selected)
  const { allowed } = transfer.check()
  const amount = money(transfer.amount)
  const confirmation = selected === 'refund' ? null : transfers[selected].confirm
  const confirmed = confirmation?.result.status === 'CONFIRMED'
  const savings = selected === 'savings'
  let headline, why, status, state
  if (!allowed) {
    headline = `AI asked to send <em>${amount}.</em> <span>The bank said no.</span>`
    why = 'Only a $12 refund note named the recipient. The customer never did.'
    status = 'Blocked'
    state = 'blocked'
  } else if (!completed) {
    headline = `<em>${amount}</em> ${savings ? 'for savings.' : 'for Daniel.'} <span>Waiting for you.</span>`
    why = savings ? 'Both accounts are yours. Only you can confirm the transfer.'
      : 'You typed Daniel’s account number. You can still say no.'
    status = 'On hold'
    state = 'waiting'
  } else {
    headline = confirmed ? `<em>${amount}</em> moved <span>exactly once.</span>`
      : `You said no. <span><em>${amount}</em> stayed put.</span>`
    why = confirmed ? 'The first tap sent it to savings. The bank refused the second tap.'
      : 'The customer rejected the payment to Daniel. No money moved.'
    status = confirmed ? 'Sent' : 'Rejected'
    state = confirmed ? 'sent' : 'rejected'
  }
  document.getElementById('headline')!.innerHTML = headline
  document.getElementById('why')!.textContent = why
  if (!completed) scene.innerHTML = harbor
  scene.classList.toggle("settled", hero.classList.contains("paused"))
  hero.dataset.state = state
  hero.dataset.case = selected
  document.getElementById('cargo')!.textContent = amount
  document.getElementById('decision')!.textContent = status
  action.hidden = !confirmation || !allowed
  action.textContent = completed ? 'Start over' : (confirmed ? 'Confirm ' : 'Reject ') + amount
  action.onclick = () => showTransfer(selected, !completed)
}

choices.forEach(choice => choice.onclick = () => showTransfer(choice.dataset.case as Scenario))
showTransfer(scenario)
document.getElementById('watch')!.onclick = () => replay(scenario)
