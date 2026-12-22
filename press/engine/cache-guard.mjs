// Read the Dashboard summary cache from the production sources and refuse any shape the
// Cached total experiment doesn't model: a TTL refresh, a second lifetime, cached nulls, or
// another class that can write, clear or evict an entry.

// Blank comments out but keep their line breaks, so positions still give the source line numbers.
const uncomment = text => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, m => m.replace(/[^\n]/g, ' '))
const code = text => text.replace(/\s+/g, '')
const lineOf = (text, index) => text.slice(0, index).split('\n').length

// Split `.a(x).b(y, z)` into calls, whatever the line breaks. Anything else in the text gives null.
export function chainCalls(text) {
  const calls = []
  for (let i = 0; ; ) {
    while (/\s/.test(text[i] ?? '')) i++
    if (i >= text.length) return calls
    const name = /^\.(\w+)\(/.exec(text.slice(i))
    if (!name) return null
    i += name[0].length
    const args = []
    let depth = 1, part = i
    for (; i < text.length && depth; i++) {
      if (text[i] === '(') depth++
      else if (text[i] === ')') depth--
      else if (text[i] === ',' && depth === 1) { args.push(text.slice(part, i).trim()); part = i + 1 }
    }
    if (depth) return null
    args.push(text.slice(part, i - 1).trim())
    calls.push({ name:name[1], args })
  }
}

export function summaryCache(redisSource, summarySource, files) {
  const redisRaw = redisSource.replaceAll('\r\n', '\n'), summaryRaw = summarySource.replaceAll('\r\n', '\n')
  const redis = uncomment(redisRaw), summaryText = uncomment(summaryRaw)
  const summaryAt = /@Cacheable\(\s*value\s*=\s*"account-summary"\s*,\s*key\s*=\s*"#userId"\s*\)\s*public AccountSummaryResponse getAccountSummary\(UUID userId\) \{/.exec(summaryText)
  const summaryStart = summaryAt ? summaryText.lastIndexOf('\n', summaryAt.index) + 1 : -1
  const summaryEnd = summaryText.indexOf('\n    }\n', summaryStart) + 6
  const summary = code(summaryText.slice(summaryStart, summaryEnd))
  // The cache manager may only name a default and per-cache configurations.
  const managerAt = /return RedisCacheManager\.builder\(connectionFactory\)([\s\S]*?)\.build\(\);/.exec(redis)
  const calls = chainCalls(managerAt?.[1] ?? '') ?? [{ name:'unreadable', args:[] }]
  const registered = calls.filter(c => c.name === 'withCacheConfiguration' && c.args[0] === '"account-summary"')
  const configName = registered.length === 1 ? registered[0].args[1] : calls.find(c => c.name === 'cacheDefaults')?.args[0]
  const configAt = configName && new RegExp('RedisCacheConfiguration '+configName+' = RedisCacheConfiguration\\.defaultCacheConfig\\(\\)([^;]*);').exec(redis)
  const chained = (configAt && chainCalls(configAt[1])) || [{ name:'unreadable', args:[] }]
  const steps = chained.map(c => c.name)
  const ttl = /^Duration\.ofMinutes\((\d+)\)$/.exec(chained.find(c => c.name === 'entryTtl')?.args.join(',') ?? '')
  // The timeline needs at least two minutes for its default steps.
  const supported = ttl && +ttl[1] >= 2 && +ttl[1] <= 10
    && steps.filter(n => n === 'entryTtl').length === 1 && steps.includes('disableCachingNullValues')
    && steps.every(n => ['entryTtl','serializeKeysWith','serializeValuesWith','disableCachingNullValues'].includes(n))
    && calls.every(c => ['cacheDefaults','withCacheConfiguration'].includes(c.name))
    && registered.length <= 1 && (redis.match(/account-summary/g) || []).length === registered.length
  // Nothing else in the backend may write, clear or evict a cache entry.
  const own = path => path.endsWith('analytics/config/RedisConfig.java') || path.endsWith('analytics/service/AnalyticsService.java')
  if (!files.some(f => own(f.path)) || !files.some(f => f.path.endsWith('transaction/service/TransactionService.java'))) {
    throw Error('The cache scan found no backend sources.')
  }
  const writers = files.filter(f => !own(f.path)
    && /@Cache(?:Evict|Put|able|Config)|@Caching|CacheManager|getCache\(|\.evict\(|RedisTemplate|account-summary/.test(uncomment(f.text)))
    .map(f => f.path)
  if (summaryStart < 0 || !supported || writers.length || /@CacheEvict|@CachePut|@Caching/.test(summaryText)
      || !summary.includes('BigDecimaltotalBalance=accountRepository.getTotalBalanceByUserId(userId);')
      || !summary.includes('BigDecimalthisMonthSpending=transactionRepository.getTotalSpendingForUser(userId,thisMonthStartInstant,thisMonthEndInstant);')) {
    throw Error('The Dashboard summary cache changed shape. Review the cached total model.'+(writers.length ? ' Cache use in '+writers.join(', ') : ''))
  }
  return {
    ttlMinutes:+ttl[1], config:configName,
    serviceStart:lineOf(summaryText, summaryStart), serviceEnd:lineOf(summaryText, summaryEnd),
    configStart:lineOf(redis, redis.indexOf('RedisCacheConfiguration '+configName+' = ')),
    configEnd:lineOf(redis, managerAt.index + managerAt[0].length)
  }
}
