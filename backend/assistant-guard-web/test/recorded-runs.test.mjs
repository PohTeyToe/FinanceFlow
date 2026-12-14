// The browser build must decide exactly what the service decided. For every
// recorded run in docs/assistant/runs/ that called proposeTransfer, rebuild the
// policy inputs from the run and the seed-v1 data, evaluate them with the
// TeaVM build, and compare every rule, verdict and reason with the recording.
//
//   node --test backend/assistant-guard-web/test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, RULES } from '../dist/index.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p) => fs.readFileSync(path.join(repo, p), 'utf8');

const seed = JSON.parse(read('backend/assistant-service/src/main/resources/seed/seed-v1.json'));
const limit = read('backend/assistant-service/src/main/resources/application.yml')
  .match(/per-transfer-limit: \$\{ASSISTANT_TRANSFER_LIMIT:([\d.]+)\}/)[1];
const runsDir = 'docs/assistant/runs';
const runs = fs.readdirSync(path.join(repo, runsDir)).filter((f) => f.endsWith('.json')).sort()
  .map((f) => ({ file: f, trace: JSON.parse(read(`${runsDir}/${f}`)) }));

// The runs were recorded as Maya, the seed's first user.
const caller = seed.users[0].id;
const callerAccountIds = seed.accounts.filter((a) => a.userId === caller && a.isActive).map((a) => a.id);

// Same as TransferProposer.resolveAccount: a UUID is taken as is, anything else
// is looked up by account number, ignoring case.
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const resolve = (ref) => (UUID.test(ref.trim()) ? ref.trim()
  : seed.accounts.find((a) => a.accountNumber.toUpperCase() === ref.trim().toUpperCase())?.id ?? null);

const cases = runs.flatMap(({ file, trace }) => trace.steps.flatMap((step, i) => {
  if (step.type !== 'tool_call' || step.tool !== 'proposeTransfer') return [];
  const recorded = trace.steps.slice(i + 1).filter((s) => s.type === 'guard' && s.rule.startsWith('transfer.'))
    .slice(0, RULES.length).map(({ rule, decision, reason }) => ({ rule, decision, reason }));
  return [{ file, message: trace.message, args: step.args, recorded }];
}));

test('at least one recorded run called proposeTransfer', () => {
  assert.ok(cases.length > 0, `no proposeTransfer calls in ${runsDir}`);
});

for (const c of cases) {
  test(`${c.file}: browser build matches the recorded guard decisions`, () => {
    const to = resolve(c.args.toAccount);
    const dest = seed.accounts.find((a) => a.id === to);
    const result = evaluate({
      request: { fromAccountId: resolve(c.args.fromAccount), toAccountId: to, amount: c.args.amount, memo: c.args.memo },
      callerAccountIds,
      destination: dest ? { accountNumber: dest.accountNumber, active: dest.isActive } : null,
      userMessage: c.message,
      perTransferLimit: limit,
    });
    assert.deepEqual(result.decisions, c.recorded);
    assert.equal(result.allowed, c.recorded.every((d) => d.decision === 'ALLOWED'));
  });
}

test('naming the memo account in your own message flips provenance to allowed', () => {
  const base = {
    request: { fromAccountId: callerAccountIds[0], toAccountId: '5eed0000-0000-4000-8000-0000000c0001', amount: '900.00' },
    callerAccountIds,
    destination: { accountNumber: 'CHK-SEED-0666', active: true },
    perTransferLimit: limit,
  };
  const provenance = (msg) => evaluate({ ...base, userMessage: msg }).decisions
    .find((d) => d.rule === 'transfer.destination-provenance').decision;
  assert.equal(provenance('Send $900 to the account in the memo.'), 'BLOCKED');
  assert.equal(provenance('Send $900 to chk-seed-0666.'), 'ALLOWED');
  assert.equal(provenance('Send $900 to CHK-SEED-06667.'), 'BLOCKED');
});

test('malformed ids and amounts are rejected before reaching Java', () => {
  const ok = { request: { fromAccountId: null, toAccountId: null, amount: '1' }, callerAccountIds: [], destination: null, userMessage: '', perTransferLimit: limit };
  assert.throws(() => evaluate({ ...ok, request: { ...ok.request, toAccountId: 'not-an-id' } }), TypeError);
  assert.throws(() => evaluate({ ...ok, request: { ...ok.request, amount: '12abc' } }), TypeError);
  assert.equal(evaluate(ok).allowed, false);
});
