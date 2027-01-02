// Compile the bodies in the checked-out revision. Never write into the service tree.
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { prepareGuard } from './guard.mjs'
import { summaryCache } from './cache-guard.mjs'
import { prepareAuth } from './auth.mjs'
import { prepareOffers } from './offers.mjs'
import { prepareMonths } from './months.mjs'
import { preparePower } from './power.mjs'
import { prepareLocks } from './locks.mjs'
import { prepareParts } from './parts.mjs'
import { prepareAnswers } from './fib.mjs'
import { prepareAgain } from './again.mjs'
import { gatewayLimits } from './gateway.mjs'
import { gatewayFiles } from './gateway-files.mjs'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const upstream = '../../backend/transaction-service/src/main/java/com/financeflow/transaction/'
const service = 'service/TransactionService.java'
const source = readFileSync(upstream + service, 'utf8').replaceAll('\r\n', '\n')
const start = source.indexOf('    public TransactionDto deposit(')
const end = source.indexOf('    /**\n     * Stores keys as sha256(userId + ":" + key)')
// From the first deposit to the last helper that builds a row. The adapter supplies everything these call.
const methods = source.slice(start, end).trimEnd()
const members = ['public TransactionDto deposit(DepositRequest request, UUID userId, String key)',
  'public TransactionDto withdraw(WithdrawRequest request, UUID userId, String key)',
  'public TransactionDto transfer(TransferRequest request, UUID userId, String key)',
  'public TransactionDto settle(MoneyMove request, UUID userId, String key)',
  'private Optional<TransactionDto> lockAndFindDecision(MoneyMove request, String scopedKey)',
  'private MoneyRefusedException refuse(String scopedKey, MoneyMove request, int status, String reason)',
  'private TransactionDto move(MoneyMove request, UUID userId, String key)',
  'private static void requireSameRequest(MoneyMove request, MoneyMove previous)',
  'private record LockedAccounts(Account source, Account destination)',
  'private LockedAccounts lockAndCheck(MoneyMove request, UUID userId)',
  'private Transaction entry(Account account, TransactionType type, MoneyMove request, UUID otherAccount,']
if (start < 0 || end < start || members.some(member => methods.split('\n    '+member).length !== 2) || !methods.endsWith('}')) {
  throw Error('Transaction methods changed shape. Review the browser adapter.')
}
// Every method runs in the class's one transaction. A recorded refusal is the only exception that still commits.
if (!source.includes('\n@Service\n@Transactional(noRollbackFor = MoneyRefusedException.class)\n') || methods.includes('@Transactional')) {
  throw Error('The transaction around a payment changed. Review the browser adapter.')
}
// Closing an account runs account-service's rule against the same in-memory rows.
const accountService = '../../backend/account-service/src/main/java/com/financeflow/account/service/AccountService.java'
const accountSource = readFileSync(accountService, 'utf8').replaceAll('\r\n', '\n')
const closeStart = accountSource.indexOf('    public void deactivateAccount(')
const closeEnd = accountSource.indexOf('\n    }\n', closeStart) + 6
const close = accountSource.slice(closeStart, closeEnd)
if (closeStart < 0 || !close.includes('findByIdAndUserIdForUpdate(accountId, userId)')
    || !close.includes('.filter(Account::getIsActive)') || !close.includes('getBalance().signum() != 0')
    || !close.includes('account.setIsActive(false);') || /\bnew (?!AccountNotFoundException|IllegalArgumentException)/.test(close)) {
  throw Error('Account closing changed shape. Review the browser adapter.')
}
// Statement pages model the history query in the browser: offset pages, newest first.
const listStart = source.indexOf('    public PagedResponse<TransactionDto> listTransactions(')
const listEnd = source.indexOf('\n    }\n', listStart) + 6
// Compare code without comments or line breaks. The PostgreSQL comparisons check the behavior.
const code = text => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replace(/\s+/g, '')
const list = code(source.slice(listStart, listEnd))
const specification = code(readFileSync(upstream + 'repository/TransactionSpecification.java', 'utf8'))
if (listStart < 0 || !list.includes('Pageablepageable=PageRequest.of(page,size);')
    || !list.includes('transactionRepository.findAll(spec,pageable);')
    || specification.match(/orderBy\(/g)?.length !== 1
    || !specification.includes('query.orderBy(criteriaBuilder.desc(root.get("createdAt")));')) {
  throw Error('Transaction history paging changed shape. Review the statement pages model.')
}
const output = 'target/sources/'
rmSync(output, { recursive: true, force: true })
mkdirSync(output, { recursive: true })
for (const path of [
  'model/Account', 'model/AccountType', 'model/Transaction', 'model/TransactionType',
  'model/TransactionStatus', 'dto/TransferRequest', 'dto/TransactionDto', 'dto/DepositRequest', 'dto/WithdrawRequest',
  'model/MoneyMove', 'model/MoneyRefusal',
  'exception/AccountNotFoundException', 'exception/IdempotencyKeyConflictException',
  'exception/InsufficientFundsException', 'exception/MoneyRefusedException'
]) {
  let contents = readFileSync(upstream + path + '.java', 'utf8').replace('import java.util.UUID;', 'import press.UUID;')
  // Nobody sees when a refusal was recorded, so the small clock from Signed out will do.
  if (path === 'model/MoneyRefusal') contents = contents.replace('import java.time.Instant;', 'import press.Instant;')
    .replace('import java.time.temporal.ChronoUnit;', 'import press.ChronoUnit;')
  writeFileSync(output + path.split('/')[1] + '.java', contents)
}
for (const name of ['UUID', 'ChronoUnit']) writeFileSync(output + name + '.java', readFileSync(name + '.java', 'utf8'))
const template = readFileSync('Machine.java.in', 'utf8')
writeFileSync(output + 'Machine.java', template.replace('// SERVICE_METHODS', () => methods)
  .replace('// ACCOUNT_METHODS', () => close))
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
prepareGuard(revision)
prepareAuth(output)
prepareOffers(output)
prepareMonths(output)
preparePower(output)
prepareLocks(output)
prepareParts(output)
prepareAnswers(output)
prepareAgain(output)
// Use analytics' actual native query on the paired rows created by the downloaded test.
const repository = 'backend/analytics-service/src/main/java/com/financeflow/analytics/repository/TransactionRepository.java'
const analytics = readFileSync('../../'+repository,'utf8').replaceAll('\r\n','\n')
const select = analytics.match(/String SQL_MONTHLY = """\n([\s\S]*?)""";/)
const where = analytics.match(/@Query\(value = SQL_MONTHLY \+ "([^"]+)" \+ SQL_MONTHLY_GROUP, nativeQuery = true\)\s+List<Object\[\]> getMonthlyTrendForUser\(/)
const group = analytics.match(/String SQL_MONTHLY_GROUP = """\n([\s\S]*?)""";/)
if (!select || !where || !group) throw Error('Review the monthly spending query before exporting tests.')
writeFileSync('target/monthly.json', JSON.stringify({
  repository, sql: (select[1] + where[1] + group[1]).replace(/^ {8}/gm,'').trim()
}))
// Cached total: the Dashboard's summary comes from a Redis cache. Read its lifetime from the
// production RedisConfig and stop if anything can refresh or clear the entry before it expires.
const analyticsRoot = '../../backend/analytics-service/src/main/java/com/financeflow/analytics/'
const backend = execFileSync('git',['ls-files','--','../../backend/*/src/main/java/**/*.java'],{ encoding:'utf8' }).split('\n').filter(Boolean)
writeFileSync('target/cache.json', JSON.stringify(summaryCache(
  readFileSync(analyticsRoot+'config/RedisConfig.java','utf8'),
  readFileSync(analyticsRoot+'service/AnalyticsService.java','utf8'),
  backend.map(path => ({ path, text:readFileSync(path,'utf8') })))))
// Timed out: how long the gateway waits for a payment, and when it stops asking.
writeFileSync('target/gateway.json', JSON.stringify(gatewayLimits(gatewayFiles())))
const startLine = source.slice(0, start).split('\n').length
const java = readFileSync('../../backend/pom.xml','utf8').match(/<java\.version>(\d+)<\/java\.version>/)[1]
writeFileSync('target/source.json', JSON.stringify({
  revision, java, startLine, endLine: startLine + methods.split('\n').length - 1,
  listStart: source.slice(0, listStart).split('\n').length,
  listEnd: source.slice(0, listEnd).split('\n').length - 1,
  closeStart: accountSource.slice(0, closeStart).split('\n').length,
  closeEnd: accountSource.slice(0, closeEnd).split('\n').length - 1
}))
