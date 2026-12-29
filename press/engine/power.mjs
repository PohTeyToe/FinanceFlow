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
export const uncomment = text => text.replace(/\/\*[\s\S]*?\*\/|(^|\s)(\/\/|#|--).*$/gm, '$1')

export function checkPower({ service, compose, code, settings, schema }) {
  const start = service.indexOf('\n    public TransactionDto transfer('), end = service.indexOf('    /**\n     * Stores keys as sha256(')
  const bodies = uncomment(service.slice(start, end)), text = squeeze(bodies)
  // The class puts each transfer in one transaction. Only a recorded refusal commits as well, and it comes before any write.
  // The two other annotations belong to the statement pages.
  if (start < 0 || end < start || !service.includes('\n@Service\n@Transactional(noRollbackFor = MoneyRefusedException.class)\n')
      || uncomment(service).match(/@Transactional.*(?:\n.*)?/g)?.join() !== ['@Transactional(noRollbackFor = MoneyRefusedException.class)\n@RequiredArgsConstructor',
        '@Transactional(readOnly = true)\n    public PagedResponse<TransactionDto> listTransactions(', '@Transactional(readOnly = true)\n    public TransactionDto getTransaction(UUID transactionId, UUID userId) {'].join()) stop('The transaction around a transfer')
  // Hibernate updates the balances in the order they were locked. The page shows Jo with the lower id.
  if (!text.includes(squeeze(`if (fromId.compareTo(toId) < 0) {
      from = accountRepository.findByIdWithLock(fromId); to = accountRepository.findByIdWithLock(toId);
    } else { to = accountRepository.findByIdWithLock(toId); from = accountRepository.findByIdWithLock(fromId); }`))
      || bodies.match(/accountRepository\s*\.\s*find\w+/g)?.map(squeeze).join() !== ['AndUserId', '', '', '', ''].map(by => 'accountRepository.findById'+by+'WithLock').join()) stop('The order a transfer locks the accounts')
  // With a key, three reads come before the accounts: its lock, a receipt, then a refusal.
  if (text.match(/(?:transactionRepository|entityManager)\.(?!save\(|persist\(|flush\(|refresh\()\w+/g)?.join() !== 'transactionRepository.lockRequest,transactionRepository.findByIdempotencyKey,entityManager.find'
      || !text.includes('privateTransactionDtomove(MoneyMoverequest,UUIDuserId,Stringkey){StringscopedKey=scopeIdempotencyKey(userId,key);if(scopedKey!=null){varresult=lockAndFindDecision(request,scopedKey);'
        +'if(result.isPresent()){returnresult.get();}}LockedAccountsaccounts;try{accounts=lockAndCheck(request,userId);}')) stop('What a transfer looks up for its key')
  // Each of those reads keeps its account locked until the commit.
  const accounts = squeeze(uncomment(code.find(file => file.path.endsWith('/repository/AccountRepository.java'))?.text ?? ''))
  for (const [name, owner] of [['findByIdWithLock', ''], ['findByIdAndUserIdWithLock', 'ANDa.userId=:userId']]) {
    if (!accounts.includes('@Lock(LockModeType.PESSIMISTIC_WRITE)@Query("SELECTaFROMAccountaWHEREa.id=:id'+owner+'ANDa.isActive=true")Optional<Account>'+name+'(')) stop('How a transfer locks an account')
  }
  // Both rows wait for one flush. With a key it comes before the reply, without one at the commit.
  const saves = [...bodies.matchAll(/(\w+?)(?:Repository|Manager)\s*\.\s*(save\w*|flush|delete\w*|persist|merge|remove|refresh|create\w*)\(\s*((?:entry\(\s*)?\w*)/g)].map(m => m[1]+'.'+m[2]+' '+squeeze(m[3]))
  if (saves.join() !== ['entity.persist refusal', 'account.save source', 'account.save destination', 'transaction.save entry(source',
    'transaction.save entry(destination', 'entity.flush ', 'entity.refresh receipt'].join()
      || !text.includes('if(scopedKey!=null){entityManager.flush();entityManager.refresh(receipt);}returnTransactionDto.fromEntity(receipt);}')) stop('What a transfer writes')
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
  const scripts = [schema, ...settings.filter(file => file.path.endsWith('.sql')).map(file => file.text)]
  if (scripts.some(text => /UNLOGGED|TRIGGER|synchronous_commit|fsync/i.test(uncomment(text)))) stop('The database schema')
}

export function preparePower(output) {
  checkPower(powerFiles())
  copyFileSync('Power.java', output+'Power.java')
}
