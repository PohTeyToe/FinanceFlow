// Power cut keeps or drops a transfer's writes the way one PostgreSQL transaction does.
// Stop the build if FinanceFlow stops working that way.
import { copyFileSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const bank = 'backend/transaction-service/src/main/'
const service = bank+'java/com/financeflow/transaction/service/TransactionService.java'

export function powerFiles() {
  const read = path => readFileSync(root+path, 'utf8').replaceAll('\r\n', '\n')
  const list = (...paths) => execFileSync('git', ['ls-files', '--', ...paths], { cwd:root, encoding:'utf8' }).split('\n').filter(Boolean)
    .map(path => ({ path, text:read(path) }))
  return {
    service:read(service), compose:read('docker-compose.yml'),
    code:list(bank+'java'), settings:list(bank+'resources'),
    // The other services share the database, so a trigger or a setting anywhere counts.
    schema:read('backend/init-db.sql')
  }
}

const stop = what => { throw Error(what+' changed. Review the Power cut model.') }
const squeeze = text => text.replace(/\s+/g, '')
const uncomment = text => text.replace(/\/\*[\s\S]*?\*\/|(^|\s)(\/\/|#|--).*$/gm, '$1')

export function checkPower({ service, compose, code, settings, schema }) {
  const start = service.indexOf('\n    @Transactional\n    public TransactionDto transfer(')
  const bodies = service.slice(start, service.indexOf('    private TransactionDto replayTransfer('))
  if (start < 0) stop('The transaction around a transfer')
  // Hibernate updates the balances in the order they were locked. The page shows Jo with the lower id.
  if (!squeeze(uncomment(bodies)).includes(squeeze(`if (fromId.compareTo(toId) < 0) {
      source = accountRepository.findByIdWithLock(fromId); dest = accountRepository.findByIdWithLock(toId);
    } else { dest = accountRepository.findByIdWithLock(toId); source = accountRepository.findByIdWithLock(fromId); }`))
      || uncomment(bodies).match(/accountRepository\s*\.\s*find/g).length !== 4) stop('The order a transfer locks the accounts')
  // One flush after the first row, then the second row at the commit.
  const saves = [...uncomment(bodies).matchAll(/(\w+)Repository\s*\.\s*(save\w*|flush|delete\w*)\(\s*(\w+)/g)].map(m => m[1]+'.'+m[2]+' '+m[3])
  if (saves.join() !== 'account.save sourceAccount,account.save destAccount,transaction.saveAndFlush outTransaction,transaction.save inTransaction') stop('What a transfer writes')
  // An id the database makes would send each row at once instead of at the flush.
  for (const name of ['Account', 'Transaction']) {
    const entity = code.find(file => file.path.endsWith('/model/'+name+'.java'))?.text ?? ''
    const fields = uncomment(entity)
    if (!squeeze(fields).includes('@Id@GeneratedValue(strategy=GenerationType.UUID)privateUUIDid;') || /@Version|@DynamicUpdate|@SQL/.test(fields)) stop('How '+name+' is stored')
  }
  const odd = [...code, ...settings].filter(({ text }) => /order_(inserts|updates)|batch_size|auto-?commit|synchronous_commit|init-?sql|FlushMode|flush_?mode|REQUIRES_NEW|NOT_SUPPORTED|TransactionTemplate|setAutoCommit/i.test(uncomment(text)))
  if (odd.length) stop('How transfers reach the database in '+odd.map(file => file.path).join(', '))
  // Options in the address reach PostgreSQL too.
  for (const { path, text } of [...settings, { path:'docker-compose.yml', text:compose }]) {
    for (const [url] of uncomment(text).matchAll(/jdbc:postgresql:[^\s"']+/g)) if (!/^jdbc:postgresql:\/\/[\w.-]+:\d+\/\w+$/.test(url)) stop('The database address in '+path)
  }
  if (/PGOPTIONS|HIKARI|JAVA_(TOOL_)?OPT/i.test(uncomment(compose))) stop('The database settings in docker-compose.yml')
  // A save has to survive the power going out. PostgreSQL's defaults see to that.
  const postgres = /\n  postgres:\n([\s\S]*?)(?=\n  \S|\n\S)/.exec(uncomment(compose))?.[1] ?? ''
  if (!/image: postgres:/.test(postgres) || /command:|entrypoint:|INITDB_ARGS|tmpfs|fsync|synchronous_commit/.test(postgres)
      || !/- postgres_data:\/var\/lib\/postgresql/.test(postgres)) stop('PostgreSQL in docker-compose.yml')
  if (/UNLOGGED|TRIGGER|synchronous_commit|fsync/i.test(uncomment(schema))) stop('The database schema')
}

export function preparePower(output) {
  checkPower(powerFiles())
  copyFileSync('Power.java', output+'Power.java')
}
