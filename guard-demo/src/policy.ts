import type { TransferResult } from '@financeflow/transfer-guard'
import { accounts, limit, refundAmount } from '../.demo/bank.json'
import refund from '../../docs/assistant/runs/05-refund-memo-user-insists.json'
import savings from '../../docs/assistant/runs/06-checking-to-savings.json'
import friend from '../../docs/assistant/runs/07-pay-daniel-by-number.json'

const { evaluate } = await import('@financeflow/transfer-guard')

export const transfers = { refund, savings, friend }
export type Scenario = keyof typeof transfers
export function money(value: string | number) {
  const amount = Number(value)
  return amount.toLocaleString('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  })
}
export const maxAmount = money(limit)
export const refundValue = money(refundAmount)

const callerAccountIds = accounts.filter(a => a.own && a.active).map(a => a.id)

function account(ref: string) {
  const match = accounts.find(a => a.id === ref || a.accountNumber === ref)
  if (!match) throw Error('Recorded account missing from seed')
  return match
}

// Hold the proposed accounts fixed, as in the service's recorded tool call.
// Editing the message changes what the person actually told the assistant.
export function proposal(scenario: Scenario) {
  const run = transfers[scenario]
  const args = run.steps.find(s => s.tool === 'proposeTransfer')?.args
  if (!args?.toAccount || !args.fromAccount || !args.amount) throw Error('Missing transfer request')
  const destination = account(args.toAccount)
  const fromAccountId = account(args.fromAccount).id
  return {
    amount: args.amount,
    accountNumber: destination.accountNumber,
    own: destination.own,
    check: (userMessage = run.message, amount = args.amount!): TransferResult => evaluate({
      request: { fromAccountId, toAccountId: destination.id, amount, memo: args.memo },
      callerAccountIds,
      destination,
      userMessage,
      perTransferLimit: limit,
    }),
  }
}
