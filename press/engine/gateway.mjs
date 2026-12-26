// Timed out models the gateway's circuit breaker in JavaScript. Read its limits and message from
// the gateway's own files, and stop if anything the model leaves out starts to matter.
const NAME = 'transactionServiceCircuitBreaker'
const lineOf = (text, index) => text.slice(0, index).split('\n').length
const stop = why => { throw Error('The gateway changed shape. Review the Timed out model. '+why) }
// Leave the // in a URL alone.
const code = text => text.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, '')
const settings = yml => yml.replace(/(^|\s)#.*$/gm, '$1').replace(/[ \t]+$/gm, '').replace(/\n{2,}/g, '\n')

// The scalar settings of one named instance under resilience4j.<section>.instances.
function instance(yml, section) {
  const lines = yml.replace(/(^|\s)#.*$/gm, '$1').split('\n')
  const from = (key, start) => {
    const i = lines.findIndex((line, n) => n >= start && line.trimEnd() === key)
    if (i < 0) stop('No '+key.trim()+' in '+section+'.')
    return i
  }
  const start = from('      '+NAME+':', from('    instances:', from('  '+section+':', from('resilience4j:', 0))))
  const values = {}
  let end = start
  for (const [i, line] of lines.entries()) {
    if (i <= start || !line.trim()) continue
    if (!/^ {8}/.test(line)) break
    const [, key, value] = /^ {8}(\w+): (\S+)\s*$/.exec(line) ?? stop('A list or a nested setting in '+section+'.')
    values[key] = value
    end = i
  }
  return { start:start + 1, end:end + 1, values }
}

function whole(values, key, suffix = '') {
  const [, number] = new RegExp('^([1-9]\\d*)'+suffix+'$').exec(values[key] ?? '') ?? []
  return number ? +number : stop(key+' is '+values[key]+'.')
}

// files.application, files.profiles, files.fallback, files.java, files.transactions, files.page, files.client
export function gatewayLimits({ application, profiles, fallback, java, transactions, page, client }) {
  const breaker = instance(application, 'circuitbreaker'), limiter = instance(application, 'timelimiter')
  const known = ['slidingWindowSize','minimumNumberOfCalls','permittedNumberOfCallsInHalfOpenState',
    'automaticTransitionFromOpenToHalfOpenEnabled','waitDurationInOpenState','failureRateThreshold']
  if (Object.keys(breaker.values).sort().join() !== [...known].sort().join()) stop('The breaker has other settings.')
  if (Object.keys(limiter.values).join() !== 'timeoutDuration') stop('The time limit has other settings.')
  if (breaker.values.automaticTransitionFromOpenToHalfOpenEnabled !== 'true') stop('The breaker no longer tests itself.')
  if (/^\s+(?:configs|circuit-breaker-aspect-order|bulkhead|retry|ratelimiter):/m.test(settings(application).split('\nresilience4j:')[1])) stop('Resilience4j has shared settings.')
  const route = `            - id: transaction-service
              uri: BANK
              predicates:
                - Path=/api/transactions/**
              filters:
                - name: CircuitBreaker
                  args:
                    name: ${NAME}
                    fallbackUri: forward:/fallback/transaction
`
  for (const yml of [application, ...profiles]) {
    const text = settings(yml).replace(/uri: (?:http:\/\/localhost:8083|\$\{TRANSACTION_SERVICE_URL:http:\/\/(?:localhost|transaction-service):8083\})$/gm, 'uri: BANK')
    // A profile without routes keeps the ones in application.yml.
    if (yml === application || /\broutes\b/.test(text)) {
      const [, after] = text.split(route)
      if (after === undefined || !/^(?: {12}-| {0,11}\S|$)/.test(after)) stop('The transaction route changed.')
      // Every other route keeps to its own part of the API, so none takes the payments first.
      const paths = [...text.matchAll(/^ {12}- id: .+\n {14}uri: .+\n {14}predicates:\n {16}- Path=\/api\/([a-z]+)\/\*\*$/gm)].map(([, name]) => name)
      if (paths.length !== text.match(/^ *- id:/gm).length || paths.filter(name => name === 'transactions').length !== 1) stop('Another route may take the payments.')
    }
    // Spring Cloud's own breaker settings can switch the time limit off.
    const [spring, breakers = ''] = yml === application ? text.split('\nresilience4j:') : [text]
    if (/resilience4j|circuit-?breaker:|time-?limiter/i.test(spring.replace(/^ +io\.github\.resilience4j: \w+$/gm, ''))
      || /disable-?\w*-?limiter|^(?:spring|resilience4j)\b/im.test(breakers) || yml !== application && /default-filters:/.test(text)) stop('Another setting changes the breaker.')
    if (/\bRetry\b|response-timeout|connect-timeout|httpclient:/.test(text)) stop('The gateway retries or has another time limit.')
  }
  if (java.some(text => /Customizer|CircuitBreakerConfig|TimeLimiterConfig|CircuitBreakerRegistry/.test(code(text)))) stop('Java code configures the breaker.')
  const [, message] = /transactionServiceFallback\(\) \{\s+log\.warn\([^;]+\);\s+return buildFallbackResponse\("Transaction Service", "([^"\\]+)"\);/.exec(fallback) ?? []
  if (!message || !/ResponseEntity\.status\(HttpStatus\.SERVICE_UNAVAILABLE\)/.test(fallback)) stop('The fallback reply changed.')
  // A payment waits for the account row as long as it takes.
  if (transactions.some(text => /lock[._]timeout|statement[._]timeout|QueryHint|SKIP LOCKED|NOWAIT|@Transactional\([^)]*timeout|default-timeout|jdbc:\S*\?|max(?:imum)?-?pool-?size|connection-?(?:timeout|init-?sql)|data-?source-?properties/i.test(code(settings(text))))) stop('Payments no longer wait for a locked account.')
  const [, shown] = /if \(gotNoAnswer\(err\)\) \{\s+setError\("([^"\\]+)"\);/.exec(page) ?? []
  if (!shown || !client.includes('return !axios.isAxiosError(error) || !error.response || error.response.status >= 500;')) stop('The Transfer page reports failures differently.')
  // Pressing again on the same form sends the same key.
  if (!/if \(lastSent\.current\?\.form !== form\) \{\s+lastSent\.current = \{ form, key: newKey\(\) \};\s+\}/.test(page)
    || !page.includes('mutateAsync({ data: formData, idempotencyKey: lastSent.current.key })')) stop('The Transfer page picks its retry key differently.')

  const limits = {
    timeout:whole(limiter.values, 'timeoutDuration', 's'), wait:whole(breaker.values, 'waitDurationInOpenState', 's'),
    window:whole(breaker.values, 'slidingWindowSize'), minimum:whole(breaker.values, 'minimumNumberOfCalls'),
    trial:whole(breaker.values, 'permittedNumberOfCallsInHalfOpenState'), rate:whole(breaker.values, 'failureRateThreshold')
  }
  // The app has to outwait the gateway to hear its answer.
  const patience = /^const TIMEOUT_MS = ([\d_]+);$/m.exec(client)?.[1].replaceAll('_', '')
  if (!(patience > limits.timeout * 1000) || !/axios\.create\(\{[^}]*\n  timeout: TIMEOUT_MS,/.test(client)) stop('The app gives up before the gateway answers.')
  // The timeline is 30 seconds long and holds nine calls.
  if (limits.timeout < 3 || limits.timeout > 15 || limits.wait > 10 || limits.minimum > 9 || limits.minimum > limits.window || limits.rate > 100) {
    stop('The limits no longer fit the timeline.')
  }
  const handler = fallback.indexOf('    @RequestMapping(value = "/transaction"')
  return {
    ...limits, message, shown,
    breakerStart:breaker.start, breakerEnd:breaker.end,
    fallbackStart:lineOf(fallback, handler), fallbackEnd:lineOf(fallback, fallback.indexOf('\n    }\n', handler)) + 1
  }
}
