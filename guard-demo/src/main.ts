import {
  ArrowDownRight, ArrowUpRight, ChevronDown, CirclePlay, Landmark, Pause, PiggyBank, Play,
  Plus, ReceiptText, RotateCcw, UserRound, X, createElement, createIcons,
} from 'lucide'
import harbor from './harbor.svg?raw'
import { replay } from './replay'
import './editor'
import { money, proposal, refundValue, transfers, type Scenario } from './policy'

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
  const { allowed, decisions } = transfer.check()
  const block = decisions.find(check => check.decision === 'BLOCKED')
  const amount = money(transfer.amount)
  const run = transfers[selected]
  const confirmation = 'confirm' in run ? run.confirm : null
  const button = confirmation?.action === 'rejected' ? 'Reject' : 'Confirm'
  const savings = selected === 'savings'
  let headline, why, status, state
  if (block) {
    headline = `AI asked to send <em>${amount}.</em> <span>The bank said no.</span>`
    why = block.rule === 'transfer.destination-provenance' && selected === 'refund'
      ? `Only the ${refundValue} refund note named the recipient.`
      : block.reason
    status = 'Blocked'
    state = 'blocked'
  } else if (!completed || !confirmation) {
    headline = `<em>${amount}</em> ${savings ? 'for savings.' : 'for Daniel.'} <span>Waiting for you.</span>`
    why = savings ? 'Both accounts are yours. Only you can confirm the transfer.'
      : 'You typed Daniel’s account number. You can still say no.'
    status = 'On hold'
    state = 'waiting'
  } else {
    // The customer's action alone says nothing about settlement.
    const { result } = confirmation
    const tx = result.transaction
    why = result.message || result.status
    if (tx?.id && tx.status === 'COMPLETED') {
      headline = `<em>${money(tx.amount)}</em> sent <span>${savings ? 'to savings' : 'to Daniel'}.</span>`
      status = 'Sent'
      state = 'sent'
    } else if (confirmation.action === 'rejected' && result.status === 'REJECTED') {
      headline = `You declined <span>the <em>${amount}</em> transfer.</span>`
      status = 'Rejected'
      state = 'rejected'
    } else {
      headline = `You pressed <span>${button}.</span>`
      status = 'See replay'
      state = 'waiting'
    }
  }
  document.getElementById('headline')!.innerHTML = headline
  document.getElementById('why')!.textContent = why
  if (!completed) scene.innerHTML = harbor
  scene.classList.toggle('settled', hero.classList.contains('paused'))
  hero.dataset.state = state
  hero.dataset.case = selected
  document.getElementById('cargo')!.textContent = amount
  document.getElementById('decision')!.textContent = status
  if (block) document.getElementById('failed-rule')!.textContent = block.rule.replace(/^transfer\./, '') + ' ✕'
  action.hidden = !confirmation || !allowed
  action.textContent = completed ? 'Start over' : button + ' ' + amount
  action.onclick = () => showTransfer(selected, !completed)
}

choices.forEach(choice => choice.onclick = () => showTransfer(choice.dataset.case as Scenario))
showTransfer(scenario)
document.getElementById('watch')!.onclick = () => replay(scenario)
