// Types for the TeaVM build of com.financeflow.assistant.guard.TransferPolicy.
// They mirror TransferPolicy.Inputs and TransferPolicy.Result one to one.

export type RuleId =
  | 'transfer.amount'
  | 'transfer.source-owned'
  | 'transfer.not-same-account'
  | 'transfer.destination-active'
  | 'transfer.destination-provenance';

/** The rules in the order TransferPolicy.evaluate records them. */
export declare const RULES: readonly RuleId[];

export interface TransferRequest {
  /** Account id (UUID) the model asked to send from, or null. */
  fromAccountId: string | null;
  /** Account id (UUID) the model asked to send to, or null. */
  toAccountId: string | null;
  /** Decimal amount as a string, e.g. "900.00", or null. */
  amount: string | null;
  memo?: string | null;
}

export interface TransferInputs {
  request: TransferRequest;
  /** Ids of the caller's active accounts. */
  callerAccountIds: readonly string[];
  /** The account at request.toAccountId, or null when no account has that id. */
  destination: { accountNumber: string; active: boolean } | null;
  /** What the person typed in this request. The only text the provenance rule trusts. */
  userMessage: string;
  /** Per-transfer limit as a decimal string, e.g. "1000.00". */
  perTransferLimit: string;
}

export interface GuardDecision {
  rule: RuleId;
  decision: 'ALLOWED' | 'BLOCKED';
  reason: string;
}

export interface TransferResult {
  /** True when no rule blocked. */
  allowed: boolean;
  /** One decision per rule, in RULES order. */
  decisions: GuardDecision[];
}

/** Runs TransferPolicy.evaluate. Throws TypeError on a malformed id or amount. */
export declare function evaluate(inputs: TransferInputs): TransferResult;
