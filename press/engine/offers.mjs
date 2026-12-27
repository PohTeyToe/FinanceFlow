// Second thoughts runs the assistant's propose, confirm and reject bodies in the browser.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const assistant = 'backend/assistant-service/src/main/java/com/financeflow/assistant/'
const service = assistant+'proposal/ProposalConfirmationService.java'

export function offerFiles() {
  const read = path => readFileSync(root+path, 'utf8').replaceAll('\r\n', '\n')
  return {
    service:read(service), proposer:read(assistant+'proposal/TransferProposer.java'),
    policy:read(assistant+'guard/TransferPolicyService.java'), store:read(assistant+'proposal/ProposalStore.java'),
    client:read(assistant+'bank/TransferClient.java'), properties:read(assistant+'config/AssistantProperties.java'),
    yml:read('backend/assistant-service/src/main/resources/application.yml'),
    errors:read('backend/transaction-service/src/main/java/com/financeflow/transaction/exception/GlobalExceptionHandler.java')
  }
}

// The adapter keeps proposals in memory with these conditions written by hand, so they have to match.
const OPEN = "(status = 'AWAITING_CONFIRMATION' OR status = 'CHECKING' AND claimed_at < :staleBefore)"
const UPDATES = {
  claim:"SET status = 'CHECKING', claim_id = :claim, claimed_at = :now WHERE id = :id AND user_id = :userId AND expires_at > :now AND "+OPEN,
  release:"SET status = 'AWAITING_CONFIRMATION', claim_id = NULL, claimed_at = NULL WHERE id = :id AND claim_id = :claim AND status = 'CHECKING'",
  block:"SET status = 'BLOCKED', failure_reason = :reason, decided_at = :now WHERE id = :id AND claim_id = :claim AND status = 'CHECKING'",
  markSent:"SET status = 'SENT', sent_at = :now WHERE id = :id AND claim_id = :claim AND status = 'CHECKING'",
  markConfirmed:"SET status = 'CONFIRMED', transaction_id = :tx, decided_at = :now WHERE id = :id AND status = 'SENT'",
  markRefused:"SET status = 'REFUSED', failure_reason = :reason, decided_at = :now WHERE id = :id AND status = 'SENT'",
  reject:"SET status = 'REJECTED', claim_id = NULL, decided_at = :now WHERE id = :id AND user_id = :userId AND expires_at > :now AND "+OPEN,
  expire:"SET status = 'EXPIRED', claim_id = NULL, decided_at = :now WHERE id = :id AND expires_at <= :now AND "+OPEN
}

const seconds = text => { const [, n, unit] = /^(\d+)([sm])$/.exec(text) ?? []; return n * (unit === 'm' ? 60 : 1) }

export function readOffers(files) {
  const changed = what => Error(what+' changed. Review the Second thoughts adapter.')
  const slice = (source, from, to, what) => {
    const start = source.indexOf(from), end = source.indexOf(to, start)
    if (start < 0 || end < 0) throw changed(what)
    return source.slice(start, end)
  }
  const open = /String OPEN = "([^"]+)";/.exec(files.store)?.[1]
  const updates = Object.fromEntries([...files.store.matchAll(/public (?:boolean|void) (\w+)\([^)]*\) \{\s+(?:return )?jdbc\.sql\("UPDATE transfer_proposals ([\s\S]*?)\)\s*\n\s*\.param/g)]
    .map(([, name, sql]) => [name, sql.replace(/"\s*\+ "/g, '').replace(/" \+ OPEN$/, () => open).replace(/"$/, '')]))
  if (JSON.stringify(updates) !== JSON.stringify(UPDATES)) throw changed('The proposal store')
  if (!files.store.includes('"SELECT * FROM transfer_proposals WHERE id = :id AND user_id = :userId"')) throw changed('The proposal lookup')
  if (!files.client.includes('h.set("Idempotency-Key", idempotencyKey);')) throw changed('The transfer call')
  if (!/handleInsufficientFunds\([^)]*\) \{\n.*\n +return buildErrorResponse\(HttpStatus\.BAD_REQUEST,/.test(files.errors)) throw changed('The reply to a short account')
  // The adapter answers a recorded refusal with these fields. The assistant believes no other refusal.
  if (!/handleRefusal\(MoneyRefusedException ex\) \{\n +var refusal = ex\.getRefusal\(\);\n(?: +\/\/.*\n)* +HttpStatus status = HttpStatus\.valueOf\(refusal\.getStatus\(\)\);\n +return ResponseEntity\.status\(status\)\.body\(Map\.of\([^;]*"message", refusal\.getMessage\(\),\s+"outcome", "REFUSED"\)\);/.test(files.errors)) throw changed('The reply to a recorded refusal')

  const ttl = seconds(/^ {4}proposal-ttl: (\S+)$/m.exec(files.yml)?.[1])
  const limit = /^ {4}per-transfer-limit: \$\{ASSISTANT_TRANSFER_LIMIT:([\d.]+)\}$/m.exec(files.yml)?.[1]
  const wait = ['connectTimeout', 'readTimeout'].map(name => seconds(new RegExp('@DefaultValue\\("(\\w+)"\\) Duration '+name).exec(files.properties)?.[1]))
  // A tap takes a minute, so an unanswered confirm has given up before the next one.
  if (!(ttl > 60 && ttl % 60 === 0 && ttl <= 600) || !(+limit >= 60) || !(wait[0] + wait[1] < 60) || /(?:connect|read)-timeout/.test(files.yml)) throw changed('The assistant’s limits')

  const fixIds = text => text.replaceAll('UUID.randomUUID()', 'nextId()')
  const confirm = slice(files.service, '    public Decision confirm(', '    private Decision record(', 'Confirm and reject')
  const members = slice(files.service, '    static final String SENT_MESSAGE', '\n\n', 'The unanswered message')+'\n\n'
    +slice(files.service, '    public record Decision(', '\n\n', 'The reply').replace('@JsonIgnore ', '')+'\n\n'
    +fixIds(confirm)+slice(files.service, '    private static String reasons(', '\n}\n', 'Confirm and reject')
  const evaluate = slice(files.policy, '    public TransferPolicy.Result evaluate(', '\n}\n', 'The policy check')
  const propose = fixIds(slice(files.proposer, '    public Outcome propose(', '\n}\n', 'Propose'))
  // Nothing is logged in the browser, and the slices must not reach past what the adapter supplies.
  const quiet = text => text.replace(/^ +log\.(?:info|warn)\([\s\S]*?\);\n/gm, '')
  const line = text => slice(files.service, 'package ', text, 'Confirm and reject').split('\n').length
  return {
    members:quiet(members), evaluate:quiet(evaluate), propose,
    facts:{ ttlMinutes:ttl / 60, limit, service, confirmStart:line('    public Decision confirm('),
      confirmEnd:line('    /** Makes the transfer call') - 2, rejectStart:line('    public Decision reject('), rejectEnd:line('    /**\n     * Why this request could not') - 2 }
  }
}

export function prepareOffers(output) {
  const { members, evaluate, propose, facts } = readOffers(offerFiles())
  const stub = text => text.replace('import java.util.UUID;', 'import press.UUID;').replace('import java.time.Instant;', 'import press.Instant;')
    .replace('import com.fasterxml.jackson.annotation.JsonIgnoreProperties;\n', '').replaceAll('    @JsonIgnoreProperties(ignoreUnknown = true)\n', '')
  for (const path of ['guard/TransferPolicy', 'guard/GuardDecision', 'bank/AccountRecord', 'bank/BankDtos', 'proposal/Proposal', 'security/AuthenticatedUser']) {
    writeFileSync(output+path.split('/')[1]+'.java', stub(readFileSync(root+assistant+path+'.java', 'utf8').replaceAll('\r\n', '\n')))
  }
  for (const name of ['Duration', 'HttpClientErrorException', 'JacksonException']) writeFileSync(output+name+'.java', readFileSync('offers/'+name+'.java', 'utf8'))
  writeFileSync(output+'Offers.java', readFileSync('offers/Offers.java.in', 'utf8').replace('// POLICY_METHODS', () => evaluate)
    .replace('// CONFIRM_MEMBERS', () => members).replace('// PROPOSE_METHODS', () => propose))
  writeFileSync('target/offers.json', JSON.stringify(facts))
}
