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

// How the app handles a payment without an answer. Each entry is code the model copies by hand.
const APP = {
  // One lock covers sending and asking, and a tap that finds an open payment never sends a new one.
  payments:['if(!pending.length&&submission&&clicked===withdrawals&&submission.revision===journal.revision){',
    // Signing out withdraws only the taps that still wait. A later tap counts from there.
    'constclicked=withdrawals;returnexclusive(async()=>{',
    'userId,key:newKey(),...details(original),',
    "consturl='/transactions/'+(original?action:'settle');",
    'constdata=original?.data??{action,accountId,toAccountId,amount};',
    "constconfig={moneyOwner:sent.userId,headers:{'Idempotency-Key':key}};",
    // The original goes out once. Without a decision the app asks once, right away.
    'letdecision=original?awaitask(sent,original):undefined;if(!decision&&stillSignedIn())decision=awaitask(sent);',
    'constopen=journal.open.map((entry)=>entry===sent?{...entry,unreachable:true}:entry);save({...journal,open},publish);return;',
    // Only a matching receipt or a refusal the bank recorded counts as an answer.
    "if(receipt?.id&&receipt.status==='COMPLETED'&&receipt.transactionType===receiptTypes[action]&&receipt.accountId===accountId"
      +'&&(receipt.recipientAccountId??undefined)===toAccountId&&receipt.amount===amount){',
    "error.response?.data?.outcome==='REFUSED'&&[400,404].includes(error.response.status)"],
  notice:['if(sent||queued)return;', 'sent&&(sent.unreachable||problem)&&online&&!checking&&<Button', 'onClick={check}>Checknow</Button>',
    'if(checkInProgress.current||(!pending&&current.damaged===undefined))return;'],
  page:['const{revision,pending}=usePayments();if(!pending)return<TransferFormkey={revision}/>;'],
  client:["if(error.response?.status!==401||!originalRequest||SIGN_IN_PATHS.includes(originalRequest.url??'')){throwerror;}"]
}
const SAYS = {
  waiting:/if \(!sent\.unreachable\) return `([^`]+)`;/, silent:/\n    return `(We can’t reach[^`]+)`;/,
  made:/const notice = made \? `([^`]+)`/, cancelled:/: `(Your [^`]+ No money moved\.)\$\{answer\?\.reason/
}

// files.application, files.profiles, files.fallback, files.java, files.transactions, files.page, files.client, files.payments, files.notice
export function gatewayLimits({ application, profiles, fallback, java, transactions, page, client, payments, notice }) {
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
  // A question waits for a payment with the same key, but never for an account.
  const bank = transactions.map(text => code(text).replace(/\s+/g, ''))
  for (const part of ['@RequestMapping("/api/transactions")', '@PostMapping("/settle")',
    // Every payment endpoint hands its key to the service.
    ...['deposit', 'withdraw', 'transfer'].map(name => 'TransactionDtotransaction=transactionService.'+name+'(request,user.userId(),idempotencyKey);'), '.body(transactionService.settle(request.movement(),user.userId(),key));',
    // The lock comes first, so an answer never overtakes the payment.
    'transactionRepository.lockRequest(Long.parseUnsignedLong(scopedKey,0,16,16));varreceipt=transactionRepository.findByIdempotencyKey(scopedKey);',
    'publicTransactionDtosettle(MoneyMoverequest,UUIDuserId,Stringkey){StringscopedKey=scopeIdempotencyKey(userId,key);if(scopedKey==null){thrownewIllegalArgumentException("Idempotency-Keyisrequiredforsettlement");}'
      +'returnlockAndFindDecision(request,scopedKey).orElseThrow(()->refuse(scopedKey,request,400,"Cancelledbeforeitwasmade"));',
    // A payment holds its key before it waits for an account, so a question can't overtake it.
    'privateTransactionDtomove(MoneyMoverequest,UUIDuserId,Stringkey){StringscopedKey=scopeIdempotencyKey(userId,key);if(scopedKey!=null){varresult=lockAndFindDecision(request,scopedKey);'
      +'if(result.isPresent()){returnresult.get();}}LockedAccountsaccounts;try{accounts=lockAndCheck(request,userId);}',
    '@Query(value="SELECT1FROMpg_advisory_xact_lock(:key)",nativeQuery=true)intlockRequest(longkey);']) {
    if (!bank.some(text => text.includes(part))) stop('The bank takes or looks up a payment differently.')
  }
  // Settle and the three payment endpoints read the same header.
  if (!bank.some(text => text.split('@RequestHeader(value="Idempotency-Key",required=false)String').length === 5)) stop('The bank reads the key from another place.')
  const app = { payments, notice, page, client }
  for (const [name, parts] of Object.entries(APP)) {
    const text = code(app[name]).replace(/\s+/g, '')
    for (const part of parts) if (text.split(part).length !== 2) stop('The app handles a missing answer differently in its '+name+': '+part)
  }
  // One place sends the payment, one asks, and only the sign-in renewal repeats a request.
  const count = (text, pattern) => code(text).match(pattern)?.length
  if (count(payments, /\bask\(/g) !== 3 || count(payments, /\bapi\b\s*[.(]/g) !== 1 || count(client, /interceptors\.response\.use\(/g) !== 1 || count(client, /\bapi\(/g) !== 1) stop('The app sends or asks in another place.')
  // It asks again when Jo comes back or taps Check now. Nothing repeats on a timer.
  if (/setInterval|setTimeout|retry/i.test(code(payments)) || /setInterval/.test(code(notice)) || count(notice, /setTimeout/g) !== 1
    || notice.match(/addEventListener\('(\w+)', check\)/g)?.join() !== ['online', 'focus', 'pageshow', 'visibilitychange'].map(name => `addEventListener('${name}', check)`).join()) stop('The app asks the bank at other times.')
  const says = Object.fromEntries(Object.entries(SAYS).map(([name, pattern]) => {
    const text = pattern.exec(notice)?.[1].replace(/\$\{(?:name|label)\}/, '%s').replace('${accountName}', '')
    if (text?.split('%s').length !== 2 || text.includes('$')) stop('The app says something else about a missing answer.')
    return [name, text]
  }))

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
  const send = payments.indexOf('export function transact(')
  const handler = fallback.indexOf('    @RequestMapping(value = "/transaction"')
  return {
    ...limits, message, says, appStart:lineOf(payments, send), appEnd:lineOf(payments, payments.indexOf('\n}\n', send)) + 1,
    breakerStart:breaker.start, breakerEnd:breaker.end,
    fallbackStart:lineOf(fallback, handler), fallbackEnd:lineOf(fallback, fallback.indexOf('\n    }\n', handler)) + 1
  }
}
