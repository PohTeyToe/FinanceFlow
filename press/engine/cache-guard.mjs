// Read the Dashboard summary cache's lifetime from the production sources. Cached total models
// one shape: a fixed TTL that reads don't refresh, no cached nulls, and nothing that clears the
// entry early. Rather than judge each change, the build accepts the reviewed sources only:
// RedisConfig as reviewed apart from the summary's minutes, and no other cache use anywhere.
import { createHash } from 'node:crypto'

// Blank comments out but keep their line breaks, so positions still give the source line numbers.
const uncomment = text => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, m => m.replace(/[^\n]/g, ' '))
const lineOf = (text, index) => text.slice(0, index).split('\n').length
const summaryTtl = /(RedisCacheConfigurationsummaryConfig=RedisCacheConfiguration\.defaultCacheConfig\(\)\.entryTtl\(Duration\.ofMinutes\()(\d+)\)/
// SHA-256 of RedisConfig without comments, imports or whitespace, the summary's minutes as "N".
export const REVIEWED_REDIS_CONFIG = '7a5327f55747800dbe8a7572c5e9443c447894a3f1d94562eadcf5c1107ef819'
// Outside RedisConfig, cache use is only switching caching on and AnalyticsService's @Cacheable reads.
const cacheWord = /[\w.@]*(?:cach|evict|redis)\w*/gi
const allowed = { '@EnableCaching':'analytics/AnalyticsServiceApplication.java', '@Cacheable':'analytics/service/AnalyticsService.java' }

export const fingerprint = redis => {
  const flat = uncomment(redis).replace(/^\s*import [^;]*;/gm, '').replace(/\s+/g, '')
  return createHash('sha256').update(flat.replace(summaryTtl, '$1N)')).digest('hex')
}

export function summaryCache(redisSource, summarySource, files) {
  const redis = redisSource.replaceAll('\r\n', '\n'), summaryText = uncomment(summarySource.replaceAll('\r\n', '\n'))
  const ttl = summaryTtl.exec(uncomment(redis).replace(/\s+/g, ''))
  const summaryAt = /@Cacheable\(\s*value\s*=\s*"account-summary"\s*,\s*key\s*=\s*"#userId"\s*\)\s*public AccountSummaryResponse getAccountSummary\(UUID userId\) \{/.exec(summaryText)
  const summaryStart = summaryAt ? summaryText.lastIndexOf('\n', summaryAt.index) + 1 : -1
  const summaryEnd = summaryText.indexOf('\n    }\n', summaryStart) + 6
  const summary = summaryText.slice(summaryStart, summaryEnd).replace(/\s+/g, '')
  const own = path => path.endsWith('analytics/config/RedisConfig.java')
  if (!files.some(f => own(f.path)) || !files.some(f => f.path.endsWith('transaction/service/TransactionService.java'))) {
    throw Error('The cache scan found no backend sources.')
  }
  const writers = files.filter(f => !own(f.path) && (uncomment(f.text).replace(/^\s*import [^;]*;/gm, '').match(cacheWord) ?? [])
    .some(word => !allowed[word] || !f.path.endsWith(allowed[word])))
    .map(f => f.path)
  // The timeline needs at least two minutes for its default steps.
  if (fingerprint(redis) !== REVIEWED_REDIS_CONFIG || !ttl || +ttl[2] < 2 || +ttl[2] > 10 || summaryStart < 0 || writers.length
      || !summary.includes('BigDecimaltotalBalance=accountRepository.getTotalBalanceByUserId(userId);')
      || !summary.includes('BigDecimalthisMonthSpending=transactionRepository.getTotalSpendingForUser(userId,thisMonthStartInstant,thisMonthEndInstant);')) {
    throw Error('The Dashboard summary cache changed shape. Review the cached total model.'+(writers.length ? ' Cache use in '+writers.join(', ') : ''))
  }
  return {
    ttlMinutes:+ttl[2], config:'summaryConfig',
    serviceStart:lineOf(summaryText, summaryStart), serviceEnd:lineOf(summaryText, summaryEnd),
    configStart:lineOf(redis, redis.indexOf('RedisCacheConfiguration summaryConfig = ')),
    configEnd:lineOf(redis, redis.indexOf('.build();', redis.indexOf('return RedisCacheManager')))
  }
}
