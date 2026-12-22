import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chainCalls, summaryCache } from '../engine/cache-guard.mjs'

// Feed the guard the real backend sources, then one changed line at a time.
const root = fileURLToPath(new URL('../../', import.meta.url))
const analytics = 'backend/analytics-service/src/main/java/com/financeflow/analytics/'
const read = path => readFileSync(root + path, 'utf8').replaceAll('\r\n', '\n')
const redis = read(analytics + 'config/RedisConfig.java')
const summary = read(analytics + 'service/AnalyticsService.java')
const files = execFileSync('git', ['ls-files', '--', 'backend/*/src/main/java/**/*.java'], { cwd:root, encoding:'utf8' })
  .split('\n').filter(Boolean).map(path => ({ path, text:read(path) }))
const ttl3 = '.entryTtl(Duration.ofMinutes(3))'
const swap = (text, from, to) => { assert.ok(text.includes(from), from); return text.replace(from, to) }
const refuses = (r = redis, s = summary, f = files) => assert.throws(() => summaryCache(r, s, f), /changed shape|no backend sources/)

test('the production summary cache lives 3 minutes with nothing clearing it', () => {
  assert.ok(files.length > 100)
  const model = summaryCache(redis, summary, files)
  assert.equal(model.ttlMinutes, 3)
  assert.equal(model.config, 'summaryConfig')
  assert.match(redis.split('\n')[model.configStart - 1], /RedisCacheConfiguration summaryConfig = /)
  assert.match(redis.split('\n')[model.configEnd - 1], /\.build\(\);/)
  assert.match(summary.split('\n')[model.serviceStart - 1], /@Cacheable/)
})

test('a call chain splits the same way on one line or many', () => {
  assert.deepEqual(chainCalls('.a(x)\n   .b(f(1, 2), "y").c()'), [
    { name:'a', args:['x'] }, { name:'b', args:['f(1, 2)', '"y"'] }, { name:'c', args:[''] }])
  assert.equal(chainCalls('.a(x) + 1'), null)
  assert.equal(chainCalls('.a(x'), null)
})

test('a refreshed or second lifetime stops the build, inline or on its own line', () => {
  refuses(swap(redis, ttl3, ttl3 + '.enableTimeToIdle()'))
  refuses(swap(redis, ttl3, ttl3 + '\n                .enableTimeToIdle()'))
  refuses(swap(redis, ttl3, ttl3 + '.entryTtl(Duration.ofMinutes(9))'))
  refuses(swap(redis, ttl3, '.entryTtl(Duration.ofSeconds(180))'))
  refuses(swap(redis, ttl3, '.entryTtl(Duration.ofMinutes(1))'))
})

test('cached nulls, extra manager options and unreadable chains stop the build', () => {
  const summaryChain = redis.slice(redis.indexOf('RedisCacheConfiguration summaryConfig'))
  refuses(redis.replace(summaryChain, swap(summaryChain, '\n                .disableCachingNullValues();', ';')))
  refuses(swap(redis, '.cacheDefaults(defaultConfig)', '.cacheDefaults(defaultConfig).transactionAware()'))
  refuses(swap(redis, ttl3, ttl3 + ' /* */ .prefixCacheNameWith("x")'))
})

test('a commented-out summary falls back to the default lifetime or stops the build', () => {
  const registration = '.withCacheConfiguration("account-summary", summaryConfig)'
  assert.equal(summaryCache(swap(redis, registration, '// ' + registration), summary, files).ttlMinutes, 5)
  refuses(redis, swap(summary, '@Cacheable(value = "account-summary"', '// @Cacheable(value = "account-summary"'))
})

test('another class writing or evicting a cache entry stops the build', () => {
  const transfer = files.findIndex(f => f.path.endsWith('transaction/service/TransactionService.java'))
  const evicting = files.with(transfer, { ...files[transfer],
    text:files[transfer].text.replace('public class TransactionService', '@CacheEvict("account-summary")\npublic class TransactionService') })
  assert.throws(() => summaryCache(redis, summary, evicting), /Cache use in .*TransactionService\.java/)
  refuses(redis, summary, files.filter((_, i) => i !== transfer))
  refuses(redis, summary, [])
})
