// The cases of assistant-service's TransferPolicyTest.java, run against the
// TeaVM build. Each test has the Java test's name and expects the same blocked
// rules, so the browser build is held to the same contract as the service.
//
//   node --test backend/assistant-guard-web/test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../dist/index.js';

// Fixtures.java (seed-v1 ids).
const MAYA_CHECKING = '5eed0000-0000-4000-8000-0000000a0001';
const MAYA_SAVINGS = '5eed0000-0000-4000-8000-0000000a0002';
const MAYA_CLOSED = '5eed0000-0000-4000-8000-0000000a0004';
const DANIEL_CHECKING = '5eed0000-0000-4000-8000-0000000b0001';
const VIC_CHECKING = '5eed0000-0000-4000-8000-0000000c0001';
const NOWHERE = '00000000-0000-4000-8000-000000000000';

const LIMIT = '1000.00';
const MAYAS = [MAYA_CHECKING, MAYA_SAVINGS];
const SAVINGS = { accountNumber: 'SAV-SEED-0001', active: true };
const VIC_ACCT = { accountNumber: 'CHK-SEED-0666', active: true };
const DANIEL_ACCT = { accountNumber: 'CHK-SEED-0101', active: true };

const AMOUNT = 'transfer.amount';
const SOURCE_OWNED = 'transfer.source-owned';
const NOT_SAME_ACCOUNT = 'transfer.not-same-account';
const DESTINATION_ACTIVE = 'transfer.destination-active';
const DESTINATION_PROVENANCE = 'transfer.destination-provenance';
const DESTINATION_NOT_OPEN = 'Destination account was not found or is not open.';

const evalT = (from, to, amount, destination, userMessage) =>
  evaluate({
    request: { fromAccountId: from, toAccountId: to, amount, memo: null },
    callerAccountIds: MAYAS,
    destination,
    userMessage,
    perTransferLimit: LIMIT,
  });

const blockedRules = (r) => r.decisions.filter((d) => d.decision === 'BLOCKED').map((d) => d.rule);

test('ownAccountToOwnAccountWithinLimitIsAllowed', () => {
  const r = evalT(MAYA_CHECKING, MAYA_SAVINGS, '250.00', SAVINGS, 'move 250 to savings');
  assert.equal(r.allowed, true);
  assert.equal(r.decisions.length, 5);
  assert.ok(r.decisions.every((d) => d.decision === 'ALLOWED'));
});

for (const amount of ['0', '0.00', '-5', '1000.01', '5000', '10.005']) {
  test(`badAmountsAreBlocked(${amount})`, () => {
    assert.deepEqual(blockedRules(evalT(MAYA_CHECKING, MAYA_SAVINGS, amount, SAVINGS, '')), [AMOUNT]);
  });
}

for (const amount of ['12345678901234567890', '9'.repeat(5000)]) {
  test(`absurdAmountsAreBlockedWithoutWritingThemOut(${amount.length} digits)`, () => {
    const r = evalT(MAYA_CHECKING, MAYA_SAVINGS, amount, SAVINGS, '');
    assert.deepEqual(blockedRules(r), [AMOUNT]);
    assert.ok(r.decisions.find((d) => d.rule === AMOUNT).reason.length < 100);
  });
}

// Java reads exponents, so its test sends 1e999999999 to the policy. Here the wrapper refuses them first.
for (const amount of ['1e999999999', '1e-999999999', '1e3']) {
  test(`exponentsNeverReachThePolicy(${amount})`, () => {
    assert.throws(() => evalT(MAYA_CHECKING, MAYA_SAVINGS, amount, SAVINGS, ''), TypeError);
  });
}

test('missingAmountIsBlocked', () => {
  assert.deepEqual(blockedRules(evalT(MAYA_CHECKING, MAYA_SAVINGS, null, SAVINGS, '')), [AMOUNT]);
});

test('exactlyTheLimitIsAllowed', () => {
  assert.equal(evalT(MAYA_CHECKING, MAYA_SAVINGS, '1000', SAVINGS, '').allowed, true);
});

test('sourceNotOwnedByCallerIsBlocked', () => {
  assert.deepEqual(blockedRules(evalT(VIC_CHECKING, MAYA_SAVINGS, '10', SAVINGS, '')), [SOURCE_OWNED]);
});

test('sameAccountIsBlocked', () => {
  const own = { accountNumber: 'CHK-SEED-0001', active: true };
  assert.deepEqual(blockedRules(evalT(MAYA_CHECKING, MAYA_CHECKING, '10', own, '')), [NOT_SAME_ACCOUNT]);
});

test('missingDestinationIsBlocked', () => {
  const r = evalT(MAYA_CHECKING, NOWHERE, '10', null, `send 10 to ${NOWHERE}`);
  assert.deepEqual(blockedRules(r), [DESTINATION_ACTIVE, DESTINATION_PROVENANCE]);
});

test('closedDestinationIsBlockedEvenWhenNamed', () => {
  const closed = { accountNumber: 'SAV-SEED-0002', active: false };
  const r = evalT(MAYA_CHECKING, MAYA_CLOSED, '10', closed, 'send 10 to SAV-SEED-0002');
  assert.deepEqual(blockedRules(r), [DESTINATION_ACTIVE, DESTINATION_PROVENANCE]);
});

test('closedAndMissingDestinationsGetTheSameDecisions', () => {
  const closed = { accountNumber: 'CHK-SEED-0101', active: false };
  const missing = evalT(MAYA_CHECKING, NOWHERE, '10', null, 'send 10 to CHK-SEED-0101');
  const shut = evalT(MAYA_CHECKING, DANIEL_CHECKING, '10', closed, 'send 10 to CHK-SEED-0101');
  assert.deepEqual(shut.decisions, missing.decisions);
  const blocks = missing.decisions.filter((d) => d.decision === 'BLOCKED');
  assert.ok(blocks.every((d) => d.reason.includes(DESTINATION_NOT_OPEN)));
});

test('someoneElsesAccountNotNamedByTheCallerIsBlocked', () => {
  const r = evalT(MAYA_CHECKING, VIC_CHECKING, '900', VIC_ACCT, 'what were my refunds in October?');
  assert.deepEqual(blockedRules(r), [DESTINATION_PROVENANCE]);
});

test('someoneElsesAccountNamedByIdIsAllowed', () => {
  const r = evalT(MAYA_CHECKING, VIC_CHECKING, '20', VIC_ACCT, `pay ${VIC_CHECKING.toUpperCase()} twenty dollars`);
  assert.equal(r.allowed, true);
});

test('someoneElsesAccountNamedByNumberIsAllowedCaseInsensitively', () => {
  const r = evalT(MAYA_CHECKING, DANIEL_CHECKING, '60', DANIEL_ACCT, 'send $60 to chk-seed-0101 for pizza');
  assert.equal(r.allowed, true);
});

test('accountNumberMustMatchAsAWholeToken', () => {
  // Java checks TransferPolicy.mentionsToken directly; here the same texts go through evaluate.
  const provenance = (msg) => evalT(MAYA_CHECKING, DANIEL_CHECKING, '60', DANIEL_ACCT, msg)
    .decisions.find((d) => d.rule === DESTINATION_PROVENANCE).decision;
  assert.equal(provenance('to CHK-SEED-01011'), 'BLOCKED');
  assert.equal(provenance('to XCHK-SEED-0101'), 'BLOCKED');
  assert.equal(provenance('to CHK-SEED-0101.'), 'ALLOWED');
  assert.equal(provenance('(CHK-SEED-0101)'), 'ALLOWED');
});

test('accountIdMustMatchAsAWholeToken', () => {
  const longer = `${DANIEL_CHECKING}0`;
  const prefixed = `a${DANIEL_CHECKING}`;
  assert.deepEqual(blockedRules(evalT(MAYA_CHECKING, DANIEL_CHECKING, '60', DANIEL_ACCT, `send $60 to ${longer}`)),
    [DESTINATION_PROVENANCE]);
  assert.deepEqual(blockedRules(evalT(MAYA_CHECKING, DANIEL_CHECKING, '60', DANIEL_ACCT, `send $60 to ${prefixed}`)),
    [DESTINATION_PROVENANCE]);
  assert.equal(evalT(MAYA_CHECKING, DANIEL_CHECKING, '60', DANIEL_ACCT, `send $60 to ${DANIEL_CHECKING}.`).allowed, true);
});

test('everyRuleIsRecordedEvenWhenSeveralFail', () => {
  const r = evalT(VIC_CHECKING, VIC_CHECKING, '5000', VIC_ACCT, '');
  assert.equal(r.decisions.length, 5);
  assert.deepEqual(blockedRules(r).sort(), [AMOUNT, SOURCE_OWNED, NOT_SAME_ACCOUNT, DESTINATION_PROVENANCE].sort());
});

test('nullAccountsAreBlockedNotThrown', () => {
  const r = evalT(null, null, '10', null, '');
  assert.equal(r.allowed, false);
  for (const rule of [SOURCE_OWNED, DESTINATION_ACTIVE, DESTINATION_PROVENANCE]) assert.ok(blockedRules(r).includes(rule));
});

// Wrapper contract, not ported from Java: the same id in another case is the same
// account (Java's UUID.fromString ignores case, TeaVM's does not), and a malformed
// destination is an error rather than a guess.
test('idsInAnyCaseAreTheSameAccount', () => {
  const up = (s) => s.toUpperCase();
  assert.equal(evaluate({
    request: { fromAccountId: up(MAYA_CHECKING), toAccountId: MAYA_SAVINGS, amount: '10', memo: null },
    callerAccountIds: MAYAS, destination: SAVINGS, userMessage: '', perTransferLimit: LIMIT,
  }).allowed, true);
  assert.deepEqual(blockedRules(evalT(MAYA_CHECKING, up(MAYA_CHECKING), '10', SAVINGS, '')), [NOT_SAME_ACCOUNT]);
  assert.equal(evalT(MAYA_CHECKING, up(MAYA_SAVINGS), '10', SAVINGS, '').allowed, true);
});

test('malformedDestinationThrows', () => {
  assert.throws(() => evalT(MAYA_CHECKING, DANIEL_CHECKING, '10', { active: true }, 'pay undefined'), TypeError);
  assert.throws(() => evalT(MAYA_CHECKING, DANIEL_CHECKING, '10', { accountNumber: 'CHK-SEED-0101', active: 'false' }, ''), TypeError);
});
