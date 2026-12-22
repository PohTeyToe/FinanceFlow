// Read the Dashboard summary cache's lifetime from the production sources. Cached total models
// one shape: a fixed TTL that reads don't refresh, no cached nulls, and nothing that clears the
// entry early. Rather than judge each change, the build accepts the reviewed sources only:
// RedisConfig as reviewed apart from the summary's minutes, and no other cache or Redis use.
import { createHash } from 'node:crypto'

// Java text blocks, strings and char literals, read before comments so "/**" in a string stays text.
const literal = String.raw`"""(?:[^"\\]|\\[\s\S]|"(?!""))*"""|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'`
// Blank comments out but keep their line breaks, so positions still give the source line numbers.
const uncomment = text => text.replace(new RegExp('('+literal+')|/\\*[\\s\\S]*?\\*/|//.*$', 'gm'),
  (m, kept) => kept ?? m.replace(/[^\n]/g, ' '))
const lineOf = (text, index) => text.slice(0, index).split('\n').length
// Drop whitespace outside literals; a space inside a cache name still counts.
const squeeze = text => text.replace(new RegExp('('+literal+')|\\s+', 'g'), (m, kept) => kept ?? '')
// Java reads ofMinutes(010) as octal, so only plain decimal minutes count.
const summaryTtl = /(RedisCacheConfigurationsummaryConfig=RedisCacheConfiguration\.defaultCacheConfig\(\)\.entryTtl\(Duration\.ofMinutes\()([1-9]\d*)\)/
// SHA-256 of RedisConfig without comments or whitespace outside strings, the summary's minutes as "N".
export const REVIEWED_REDIS_CONFIG = '68b011bca8fc0fd1aae58ebc3037ef039d8a670a11f660d92e9283cb87b3d514'
// Outside RedisConfig, cache use is only switching caching on and AnalyticsService's @Cacheable
// reads, imports included. The summary's cache name appears once, in its own @Cacheable.
const cacheWord = /[\w.@]*(?:cach|evict|redis|lettuce|jedis|account-summary)[\w.]*/gi
const allowed = {
  'org.springframework.cache.annotation.EnableCaching':'analytics/AnalyticsServiceApplication.java',
  '@EnableCaching':'analytics/AnalyticsServiceApplication.java',
  'org.springframework.cache.annotation.Cacheable':'analytics/service/AnalyticsService.java',
  '@Cacheable':'analytics/service/AnalyticsService.java'
}
const cacheUse = (path, text) => {
  const words = uncomment(text).match(cacheWord) ?? []
  const named = words.filter(word => word.toLowerCase().includes('account-summary'))
  return words.some(word => !named.includes(word) && (!allowed[word] || !path.endsWith(allowed[word])))
    || named.length > (path.endsWith('analytics/service/AnalyticsService.java') ? 1 : 0)
}

export const fingerprint = redis => {
  const flat = squeeze(uncomment(redis))
  return createHash('sha256').update(flat.replace(summaryTtl, '$1N)')).digest('hex')
}

export function summaryCache(redisSource, summarySource, files) {
  const redis = redisSource.replaceAll('\r\n', '\n'), summaryText = uncomment(summarySource.replaceAll('\r\n', '\n'))
  const redisText = uncomment(redis), ttl = summaryTtl.exec(squeeze(redisText))
  const summaryAt = /@Cacheable\(\s*value\s*=\s*"account-summary"\s*,\s*key\s*=\s*"#userId"\s*\)\s*public\s+AccountSummaryResponse\s+getAccountSummary\(\s*UUID\s+userId\s*\)\s*\{/.exec(summaryText)
  const summaryStart = summaryAt ? summaryText.lastIndexOf('\n', summaryAt.index) + 1 : -1
  const closing = /\n    \}[ \t]*\n/g
  closing.lastIndex = Math.max(summaryStart, 0)
  const summaryEnd = (closing.exec(summaryText)?.index ?? -7) + 6
  const summary = summaryText.slice(summaryStart, summaryEnd).replace(/\s+/g, '')
  const own = path => path.endsWith('analytics/config/RedisConfig.java')
  if (!files.some(f => own(f.path)) || !files.some(f => f.path.endsWith('transaction/service/TransactionService.java'))) {
    throw Error('The cache scan found no backend sources.')
  }
  const writers = files.filter(f => !own(f.path) && cacheUse(f.path, f.text)).map(f => f.path)
  // The timeline needs at least two minutes for its default steps.
  if (fingerprint(redis) !== REVIEWED_REDIS_CONFIG || !ttl || +ttl[2] < 2 || +ttl[2] > 10 || summaryStart < 0 || summaryEnd < 0 || writers.length
      || !summary.includes('BigDecimaltotalBalance=accountRepository.getTotalBalanceByUserId(userId);')
      || !summary.includes('BigDecimalthisMonthSpending=transactionRepository.getTotalSpendingForUser(userId,thisMonthStartInstant,thisMonthEndInstant);')) {
    throw Error('The Dashboard summary cache changed shape. Review the cached total model.'+(writers.length ? ' Cache use in '+writers.join(', ') : ''))
  }
  const manager = /return\s+RedisCacheManager[\s\S]*?\.build\(\s*\)\s*;/.exec(redisText)
  return {
    ttlMinutes:+ttl[2], config:'summaryConfig',
    serviceStart:lineOf(summaryText, summaryStart), serviceEnd:lineOf(summaryText, summaryEnd),
    configStart:lineOf(redisText, /RedisCacheConfiguration\s+summaryConfig\s*=/.exec(redisText).index),
    configEnd:lineOf(redisText, manager.index + manager[0].length)
  }
}
