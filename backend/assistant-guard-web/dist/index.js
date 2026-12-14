// Typed entry point for the TeaVM build of TransferPolicy. Checks the shape of
// the inputs, then hands them to the compiled Java. Every verdict and reason
// comes from the Java code; nothing here decides anything.
import { evaluate as evaluateCompiled } from './transfer-policy.teavm.js';

export const RULES = Object.freeze([
  'transfer.amount',
  'transfer.source-owned',
  'transfer.not-same-account',
  'transfer.destination-active',
  'transfer.destination-provenance',
]);

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)$/;

function id(value, field) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !UUID.test(value.trim())) {
    throw new TypeError(`${field} must be an account id (UUID), got ${JSON.stringify(value)}`);
  }
  // Java's UUID.fromString ignores case; TeaVM's does not, so the same id in two
  // cases would count as two accounts. Lowercase here so both runtimes agree.
  return value.trim().toLowerCase();
}

function destinationOf(destination) {
  if (destination == null) return null;
  if (typeof destination.accountNumber !== 'string' || destination.accountNumber.trim() === '') {
    throw new TypeError(`destination.accountNumber must be a non-empty string, got ${JSON.stringify(destination.accountNumber)}`);
  }
  if (typeof destination.active !== 'boolean') {
    throw new TypeError(`destination.active must be a boolean, got ${JSON.stringify(destination.active)}`);
  }
  return destination;
}

function decimal(value, field, optional) {
  if (optional && (value == null || String(value).trim() === '')) return null;
  const s = String(value ?? '').trim();
  if (!DECIMAL.test(s)) throw new TypeError(`${field} must be a decimal number, got ${JSON.stringify(value)}`);
  return s;
}

export function evaluate(inputs) {
  const { request, callerAccountIds, destination, userMessage, perTransferLimit } = inputs;
  const to = id(request.toAccountId, 'request.toAccountId');
  const dest = to ? destinationOf(destination) : null;
  const json = evaluateCompiled(
    id(request.fromAccountId, 'request.fromAccountId'),
    to,
    decimal(request.amount, 'request.amount', true),
    request.memo ?? null,
    callerAccountIds.map((a, i) => id(a, `callerAccountIds[${i}]`)).filter(Boolean).join(','),
    dest ? dest.accountNumber : null,
    dest ? dest.active : false,
    String(userMessage ?? ''),
    decimal(perTransferLimit, 'perTransferLimit', false),
  );
  return JSON.parse(json);
}
