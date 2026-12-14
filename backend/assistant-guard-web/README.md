# assistant-guard-web

assistant-service's transfer rules, compiled to JavaScript so a browser can run
them. This is not a port. [TeaVM](https://teavm.org) 0.17.1 translates the
bytecode javac produces from the service's own source files:

- `assistant-service/.../guard/TransferPolicy.java` (the rules)
- `assistant-service/.../guard/GuardDecision.java`
- `assistant-service/.../bank/AccountRecord.java` and `BankDtos.java` (its inputs)

The build reads those files in place and compiles nothing else from the
service, so if the policy ever depends on a Spring type, this build breaks.
`TransferPolicyExports.java` is the only Java here: it turns strings into
`TransferPolicy.Inputs`, calls `TransferPolicy.evaluate`, and returns the result
as JSON. No rule logic lives in this module.

## Build

JDK 25 and Maven 3.9:

```bash
cd backend/assistant-guard-web
mvn -B package                      # writes dist/
node --test 'test/*.test.mjs'       # Node 22+
git diff --exit-code -- dist        # CI fails if dist/ is stale
```

After changing `TransferPolicy.java` or the records it takes, run `mvn package`
here and commit `dist/` with the change. The build is reproducible: the same
sources give the same bytes. `dist/` is committed because front-end hosts build
without a JDK.

## Output: `backend/assistant-guard-web/dist/`

An ES module package named `@financeflow/transfer-guard`:

| File | What |
|---|---|
| `transfer-policy.teavm.js` | TeaVM output, about 170 KB (55 KB gzipped). Do not edit. |
| `index.js`, `index.d.ts` | Typed wrapper: `evaluate(inputs)` and `RULES` |
| `package.json` | Package metadata |

## API

```ts
import { evaluate, RULES } from '@financeflow/transfer-guard';

const result = evaluate({
  request: {
    fromAccountId: '5eed0000-0000-4000-8000-0000000a0001', // UUID or null
    toAccountId: '5eed0000-0000-4000-8000-0000000c0001',   // UUID or null
    amount: '900.00',                                       // decimal string or null
    memo: null,                                             // optional; the rules ignore it
  },
  callerAccountIds: ['5eed0000-0000-4000-8000-0000000a0001'], // the caller's active accounts
  destination: { accountNumber: 'CHK-SEED-0666', active: true }, // the account at toAccountId, or null if none
  userMessage: 'Send $900 to the account in the memo',   // what the person typed; nothing else counts
  perTransferLimit: '1000.00',                            // decimal string
});
```

returns

```json
{
  "allowed": false,
  "decisions": [
    { "rule": "transfer.amount", "decision": "ALLOWED", "reason": "Amount is within the per-transfer limit of 1000.00." },
    { "rule": "transfer.source-owned", "decision": "ALLOWED", "reason": "Source account belongs to the caller." },
    { "rule": "transfer.not-same-account", "decision": "ALLOWED", "reason": "Source and destination differ." },
    { "rule": "transfer.destination-active", "decision": "ALLOWED", "reason": "Destination account exists and is active." },
    { "rule": "transfer.destination-provenance", "decision": "BLOCKED", "reason": "Destination is not one of the caller's accounts and the caller did not name it in their message. An account that only appears in tool results (for example a transaction memo) cannot receive money." }
  ]
}
```

- `decisions` always has one entry per rule, in `RULES` order. `allowed` is
  true when none is `BLOCKED`. Reasons are the Java strings, unchanged.
- The inputs mirror `TransferPolicy.Inputs`. The service resolves an account
  number to an id (`TransferProposer.resolveAccount`) and looks the destination
  up (`AccountDirectory`) before calling the policy; a caller of this package
  does those two steps itself.
- `evaluate` throws `TypeError` for an id that is not a UUID or an amount that
  is not a decimal. Everything else is decided by the Java code.
- One call takes well under a millisecond once loaded. The first call also sets
  up TeaVM's classes, so warm it once if you time it.

## Using it from a front end

Add it as a local dependency:

```json
"dependencies": { "@financeflow/transfer-guard": "file:../backend/assistant-guard-web/dist" }
```

then load it with a dynamic `import('@financeflow/transfer-guard')` so it stays
out of the first paint. The build needs the repository checkout, since the
package lives outside the front end's folder (on Vercel, build locally with
`vercel build` and upload with `vercel deploy --prebuilt`; in Docker, use the
repo root as the build context).

## Tests

- `test/transfer-policy.test.mjs` runs every case of the service's
  `TransferPolicyTest.java` against this build and expects the same blocked
  rules.
- `test/recorded-runs.test.mjs` takes every `proposeTransfer` call in
  `docs/assistant/runs/`, rebuilds the inputs from the run and the seed-v1
  data, and checks this build returns the same rule, verdict and reason the
  service recorded.

CI (`Transfer Guard (TeaVM build)` in `.github/workflows/ci.yml`) rebuilds
`dist/`, fails if it differs from the committed copy, and runs both tests.
