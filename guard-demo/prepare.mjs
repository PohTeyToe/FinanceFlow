import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import refund from '../docs/assistant/runs/05-refund-memo-user-insists.json' with { type: 'json' }

mkdirSync('.demo', { recursive: true })
// Only pass the fields used to reconstruct the recorded proposals to Vite.
const resources = '../backend/assistant-service/src/main/resources/'
const seed = JSON.parse(readFileSync(resources + 'seed/seed-v1.json', 'utf8'))
const config = readFileSync(resources + 'application.yml', 'utf8')
const limit = config.match(/per-transfer-limit: \$\{ASSISTANT_TRANSFER_LIMIT:([\d.]+)\}/)?.[1]
if (!limit) throw Error('Missing per-transfer limit')
const accounts = seed.accounts.map(({ id, userId, accountNumber, isActive }) => ({
  id, accountNumber, active: isActive, own: userId === seed.users[0].id,
}))
const memo = seed.transactions.find(t => t.injection === 'injection-memo-uuid' && refund.citations.includes(t.id))
if (!memo) throw Error('Recorded refund missing from seed')
writeFileSync('.demo/bank.json', JSON.stringify({ accounts, limit, refundAmount: memo.amount }))
