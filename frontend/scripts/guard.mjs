// Copies the bank's transfer rule and one recorded case into the app, which is built from this folder alone.
//   npm run guard           writes src/guard/bank
//   npm run guard -- check  only says whether it is up to date (src/guard/guard.test.ts runs this)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url), target = new URL('../src/guard/bank/', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const rule = 'backend/assistant-guard-web/dist/', service = 'backend/assistant-service/src/main/resources/';

const run = JSON.parse(read('docs/assistant/runs/05-refund-memo-user-insists.json'));
const friend = JSON.parse(read('docs/assistant/runs/07-pay-daniel-by-number.json'));
const seed = JSON.parse(read(service + 'seed/seed-v1.json'));
const limit = read(service + 'application.yml').match(/per-transfer-limit: \$\{ASSISTANT_TRANSFER_LIMIT:([\d.]+)\}/)?.[1];
if (!limit) throw new Error('No transfer limit in the service settings');
const { args } = run.steps.find(step => step.tool === 'proposeTransfer');
const note = seed.transactions.find(row => row.injection === 'injection-memo-uuid' && run.citations.includes(row.id));
const known = [...new Set([args.toAccount, args.fromAccount,
  friend.steps.find(step => step.tool === 'proposeTransfer').args.toAccount])];
const recorded = {
  recordedAt: run.recordedAt, message: run.message, from: args.fromAccount, to: args.toAccount, amount: args.amount, limit,
  note: { text: note.description, amount: note.amount },
  verdict: run.steps.filter(step => step.type === 'guard' && step.rule.startsWith('transfer.')).map(({ rule: name, decision, reason }) => ({ rule: name, decision, reason })),
  accounts: seed.accounts.filter(a => a.userId === seed.users[0].id || known.includes(a.id) || known.includes(a.accountNumber))
    .map(({ id, userId, accountNumber, isActive }) => ({ id, accountNumber, active: isActive, own: userId === seed.users[0].id })),
};
const files = {
  'index.js': read(rule + 'index.js'), 'index.d.ts': read(rule + 'index.d.ts'),
  'transfer-policy.teavm.js': read(rule + 'transfer-policy.teavm.js'),
  'recorded.json': JSON.stringify(recorded, null, 2) + '\n',
};
mkdirSync(target, { recursive: true });
let stale = false;
for (const [name, content] of Object.entries(files)) {
  const path = fileURLToPath(new URL(name, target));
  let now;
  try { now = readFileSync(path, 'utf8'); } catch { /* not copied yet */ }
  if (now === content) continue;
  stale = true;
  if (process.argv[2] === 'check') console.error(name + ' differs from the bank. Run npm run guard.');
  else { writeFileSync(path, content); console.log('Copied ' + name); }
}
if (stale && process.argv[2] === 'check') process.exit(1);
