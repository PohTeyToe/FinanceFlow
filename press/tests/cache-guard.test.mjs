import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { summaryCache } from '../engine/cache-guard.mjs'

// Feed the guard the real backend sources, then one change at a time.
const root = fileURLToPath(new URL('../../', import.meta.url))
const analytics = 'backend/analytics-service/src/main/java/com/financeflow/analytics/'
const read = path => readFileSync(root + path, 'utf8').replaceAll('\r\n', '\n')
const redis = read(analytics + 'config/RedisConfig.java')
const summary = read(analytics + 'service/AnalyticsService.java')
const files = execFileSync('git', ['ls-files', '--', 'backend/*/src/main/java/**/*.java'], { cwd:root, encoding:'utf8' })
  .split('\n').filter(Boolean).map(path => ({ path, text:read(path) }))
const ttl3 = '.entryTtl(Duration.ofMinutes(3))'
const registration = '.withCacheConfiguration("account-summary", summaryConfig)'
const swap = (text, from, to) => { assert.ok(text.includes(from), from); return text.replace(from, to) }
const refuses = (r = redis, s = summary, f = files) => assert.throws(() => summaryCache(r, s, f), /changed shape|no backend sources/)
const edit = (ending, from, to) => {
  const i = files.findIndex(f => f.path.endsWith(ending))
  return files.with(i, { ...files[i], text:swap(files[i].text, from, to) })
}

test('the production summary cache lives 3 minutes with nothing clearing it', () => {
  assert.ok(files.length > 100)
  const model = summaryCache(redis, summary, files)
  assert.equal(model.ttlMinutes, 3)
  assert.equal(model.config, 'summaryConfig')
  assert.match(redis.split('\n')[model.configStart - 1], /RedisCacheConfiguration summaryConfig = /)
  assert.match(redis.split('\n')[model.configEnd - 1], /\.build\(\);/)
  assert.match(summary.split('\n')[model.serviceStart - 1], /@Cacheable\(value = "account-summary"/)
})

test('the model follows a new summary lifetime and ignores comments and line breaks', () => {
  assert.equal(summaryCache(swap(redis, ttl3, '.entryTtl(\n Duration.ofMinutes(7) ) // longer'), summary, files).ttlMinutes, 7)
  refuses(swap(redis, ttl3, '.entryTtl(Duration.ofMinutes(1))'))
  refuses(swap(redis, ttl3, '.entryTtl(Duration.ofMinutes(11))'))
  // Java reads 010 as octal 8.
  refuses(swap(redis, ttl3, '.entryTtl(Duration.ofMinutes(010))'))
  const wrapped = summaryCache(swap(redis, 'RedisCacheConfiguration summaryConfig = ', 'RedisCacheConfiguration\n        summaryConfig =\n '),
    swap(summary, 'public AccountSummaryResponse getAccountSummary(UUID userId) {', 'public AccountSummaryResponse\n    getAccountSummary( UUID userId ) {'), files)
  assert.deepEqual([wrapped.configStart, wrapped.configEnd, wrapped.serviceStart], [80, 96, 153])
  // A comment or trailing space on the method's closing brace keeps the range.
  const lines = summary.split('\n'), close = lines.findIndex((l, i) => i > 152 && l === '    }')
  const marked = lines.map((l, i) => i === close ? l + '  // end of summary' : l).join('\n')
  assert.equal(summaryCache(redis, marked, files).serviceEnd, 223)
})

test('any other RedisConfig change stops the build until the model is reviewed', () => {
  refuses(swap(redis, ttl3, ttl3 + '.enableTimeToIdle()'))
  refuses(swap(redis, ttl3, ttl3 + '\n                .enableTimeToIdle()'))
  refuses(swap(redis, ttl3, ttl3 + '.entryTtl(Duration.ofMinutes(9))'))
  refuses(swap(redis, ttl3, '.entryTtl(Duration.ofSeconds(180))'))
  refuses(swap(redis, '        return RedisCacheManager', '        summaryConfig = summaryConfig.enableTimeToIdle();\n        return RedisCacheManager'))
  refuses(swap(redis, '        return RedisCacheManager', '        summaryConfig = summaryConfig.entryTtl(Duration.ofMinutes(9));\n        return RedisCacheManager'))
  refuses(swap(redis, registration, '// ' + registration))
  refuses(swap(redis, registration, '.withCacheConfiguration("account-summary ", summaryConfig)'))
  refuses(swap(redis, '.cacheDefaults(defaultConfig)', '.cacheDefaults(defaultConfig).transactionAware()'))
  const summaryChain = redis.slice(redis.indexOf('RedisCacheConfiguration summaryConfig'))
  refuses(redis.replace(summaryChain, swap(summaryChain, '\n                .disableCachingNullValues();', ';')))
})

test('a commented-out @Cacheable stops the build', () => {
  refuses(redis, swap(summary, '@Cacheable(value = "account-summary"', '// @Cacheable(value = "account-summary"'))
})

test('any class that writes or evicts a cache entry stops the build, AnalyticsService included', () => {
  const transfer = 'transaction/service/TransactionService.java'
  assert.throws(() => summaryCache(redis, summary, edit(transfer, 'public class TransactionService', '@CacheEvict("account-summary")\npublic class TransactionService')),
    /Cache use in .*TransactionService\.java/)
  const service = analytics.slice('backend/analytics-service/src/main/java/com/financeflow/'.length) + 'service/AnalyticsService.java'
  const evicting = '    public AccountSummaryResponse getAccountSummary(UUID userId) {'
  refuses(redis, summary, edit(service, evicting, evicting + '\n        cacheManager.getCache("account-summary").evict(userId);'))
  refuses(redis, summary, edit(service, '    @Cacheable(value = "monthly-trend"',
    '    @org.springframework.cache.annotation.CacheEvict(value = "account-summary", allEntries = true)\n    @Cacheable(value = "monthly-trend"'))
  refuses(redis, summary, edit(service, evicting, evicting + '\n        redisTemplate.delete("account-summary::" + userId);'))
  const lettuce = { path:'backend/analytics-service/src/main/java/com/financeflow/analytics/controller/ClearController.java', text:[
    'package com.financeflow.analytics.controller;',
    'import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;',
    'public class ClearController {',
    '    void clear(LettuceConnectionFactory factory, java.util.UUID userId) {',
    '        factory.getConnection().keyCommands().del(("account-summary::" + userId).getBytes());',
    '    }', '}'].join('\n') }
  refuses(redis, summary, [...files, lettuce])
  refuses(redis, summary, [...files, { ...lettuce, text:lettuce.text.replace(/^import .*\n/m, '').replace('LettuceConnectionFactory factory', 'Object factory') }])
  refuses(redis, summary, [...files, { ...lettuce, text:lettuce.text.replace('"account-summary::"', 'NAME').replace('ClearController {', 'ClearController {\n    static final String NAME = "x";') }])
  // "/**" inside a string is not a comment, so the eviction after it still counts.
  refuses(redis, summary, [...files, { path:lettuce.path, text:[
    'package com.financeflow.analytics.controller;',
    'public class ReconcileController {',
    '    static final String PATH = "/reconcile/**";',
    '    @org.springframework.cache.annotation.CacheEvict(value = "spending-by-category", allEntries = true)',
    '    public void reconcile() {}',
    '    /** Javadoc. */', '}'].join('\n') }])
  // An escaped quote inside a text block doesn't end it early.
  refuses(redis, summary, [...files, { path:lettuce.path, text:[
    'package com.financeflow.analytics.controller;',
    'public class NoteController {',
    '    static final String NOTE = """',
    '        quote \\""" then /reconcile/**',
    '        """;',
    '    @org.springframework.cache.annotation.CacheEvict(value = "spending-by-category", allEntries = true)',
    '    public void reconcile() {}',
    '    /** Javadoc. */', '}'].join('\n') }])
  refuses(redis, summary, files.filter(f => !f.path.endsWith(transfer)))
  refuses(redis, summary, [])
})
