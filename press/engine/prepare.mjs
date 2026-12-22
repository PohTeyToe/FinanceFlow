// Compile the bodies in the checked-out revision. Never write into the service tree.
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { prepareGuard } from './guard.mjs'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const upstream = '../../backend/transaction-service/src/main/java/com/financeflow/transaction/'
const service = 'service/TransactionService.java'
const source = readFileSync(upstream + service, 'utf8').replaceAll('\r\n', '\n')
const start = source.indexOf('    public TransactionDto deposit(')
const end = source.indexOf('    /**', source.indexOf('    private TransactionDto replayTransfer('))
// The adapter has no Spring container. Keep line numbers aligned with the service.
const methods = source.slice(start, end).trimEnd().replaceAll('    @Transactional\n','\n')
if (start < 0 || end < start || !methods.includes('public TransactionDto withdraw(')
    || !methods.includes('public TransactionDto transfer(') || !methods.includes('private TransactionDto executeTransfer(')
    || !methods.includes('private TransactionDto replayTransfer(') || !methods.endsWith('}')) {
  throw Error('Transaction methods changed shape. Review the browser adapter.')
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
  'exception/AccountNotFoundException', 'exception/IdempotencyKeyConflictException',
  'exception/InsufficientFundsException', 'exception/UnauthorizedAccessException'
]) {
  const contents = readFileSync(upstream + path + '.java', 'utf8')
  writeFileSync(output + path.split('/')[1] + '.java',
    contents.replace('import java.util.UUID;', 'import press.UUID;'))
}
writeFileSync(output + 'UUID.java', readFileSync('UUID.java', 'utf8'))
const template = readFileSync('Machine.java.in', 'utf8')
writeFileSync(output + 'Machine.java', template.replace('// SERVICE_METHODS', () => methods)
  .replace('// ACCOUNT_METHODS', () => close))
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
prepareGuard(revision)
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
const summarySource = readFileSync(analyticsRoot+'service/AnalyticsService.java','utf8').replaceAll('\r\n','\n')
const summaryStart = summarySource.indexOf('    @Cacheable(value = "account-summary", key = "#userId")\n    public AccountSummaryResponse getAccountSummary(UUID userId) {')
const summaryEnd = summarySource.indexOf('\n    }\n', summaryStart) + 6
const summary = code(summarySource.slice(summaryStart, summaryEnd))
const redis = readFileSync(analyticsRoot+'config/RedisConfig.java','utf8').replaceAll('\r\n','\n')
const registered = [...redis.matchAll(/\.withCacheConfiguration\("account-summary", (\w+)\)/g)].map(m => m[1])
const configName = registered.length === 1 ? registered[0] : /\.cacheDefaults\((\w+)\)/.exec(redis)?.[1]
const ttl = configName && new RegExp('RedisCacheConfiguration '+configName+' = RedisCacheConfiguration\\.defaultCacheConfig\\(\\)\\s*\\.entryTtl\\(Duration\\.ofMinutes\\((\\d+)\\)\\)').exec(redis)
// Nothing else in the backend may write, clear or evict a cache.
const grep = args => { try { return execFileSync('git',args,{ encoding:'utf8', stdio:['ignore','pipe','ignore'] }) }
  catch (error) { if (error.status === 1) return ''; throw error } }
const writers = grep(['grep','-l','-E','@CacheEvict|@CachePut|@Caching|CacheManager|getCache\\(|evict|\\.clear\\(\\)|account-summary|RedisTemplate',
  '--','../../backend/*/src/main/java']).split('\n')
  .filter(file => file && !file.endsWith('analytics/config/RedisConfig.java') && !file.endsWith('analytics/service/AnalyticsService.java'))
if (summaryStart < 0 || registered.length > 1 || !ttl || +ttl[1] < 1 || +ttl[1] > 10 || writers.length
    || /@CacheEvict|@CachePut|@Caching/.test(summarySource) || (redis.match(/account-summary/g) || []).length !== registered.length
    || !summary.includes('BigDecimaltotalBalance=accountRepository.getTotalBalanceByUserId(userId);')
    || !summary.includes('BigDecimalthisMonthSpending=transactionRepository.getTotalSpendingForUser(userId,thisMonthStartInstant,thisMonthEndInstant);')
    || !redis.includes('.disableCachingNullValues()') || !redis.includes('return RedisCacheManager.builder(connectionFactory)')) {
  throw Error('The Dashboard summary cache changed shape. Review the cached total model.')
}
const lineOf = (text, index) => text.slice(0, index).split('\n').length
const configAt = redis.indexOf('RedisCacheConfiguration '+configName+' = ')
writeFileSync('target/cache.json', JSON.stringify({
  ttlMinutes:+ttl[1], config:configName,
  serviceStart:lineOf(summarySource, summaryStart), serviceEnd:lineOf(summarySource, summaryEnd),
  configStart:lineOf(redis, configAt), configEnd:lineOf(redis, redis.indexOf('.build();', redis.indexOf('return RedisCacheManager')))
}))
const startLine = source.slice(0, start).split('\n').length
const java = readFileSync('../../backend/pom.xml','utf8').match(/<java\.version>(\d+)<\/java\.version>/)[1]
writeFileSync('target/source.json', JSON.stringify({
  revision, java, startLine, endLine: startLine + methods.split('\n').length - 1,
  listStart: source.slice(0, listStart).split('\n').length,
  listEnd: source.slice(0, listEnd).split('\n').length - 1,
  closeStart: accountSource.slice(0, closeStart).split('\n').length,
  closeEnd: accountSource.slice(0, closeEnd).split('\n').length - 1
}))
