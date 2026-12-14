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
  return value.trim();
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
  const json = evaluateCompiled(
    id(request.fromAccountId, 'request.fromAccountId'),
    to,
    decimal(request.amount, 'request.amount', true),
    request.memo ?? null,
    callerAccountIds.map((a, i) => id(a, `callerAccountIds[${i}]`)).filter(Boolean).join(','),
    to && destination ? String(destination.accountNumber) : null,
    Boolean(to && destination && destination.active),
    String(userMessage ?? ''),
    decimal(perTransferLimit, 'perTransferLimit', false),
  );
  return JSON.parse(json);
}
