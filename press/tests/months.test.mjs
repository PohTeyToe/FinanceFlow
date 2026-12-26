import test from 'node:test'
import assert from 'node:assert/strict'
import { CITIES, DECEMBER, EXAMPLES, JANUARY, LAST, MIDNIGHT, cityOf, explain, headline, listed, meaning, offsetOf, place, readMonths, trackMonths, withRetry } from '../src/months.js'
import { monthsJunit } from '../src/months-export.js'
import { monthFiles, monthMethods } from '../engine/months.mjs'
import { OPENING } from '../src/tape.js'

const run = code => trackMonths(readMonths(code))

test('a payment at 8 PM in Toronto counts in January', () => {
  const r = run()
  assert.equal(r.path, 'month/America.Toronto,u,x,32.36')
  assert.equal(r.flip, 28)
  assert.equal(new Date(r.events[0].minute * 60000).toISOString(), '2027-01-01T01:00:00.000Z')
  assert.deepEqual([r.jo, r.bank, r.chart], [{ [DECEMBER]:6000, [JANUARY]:0 }, { [DECEMBER]:0, [JANUARY]:6000 }, { [JANUARY]:6000 }])
  assert.deepEqual(r.summary, { month:JANUARY, spending:6000, change:100 })
  assert.deepEqual([r.dashboardRight, r.chartRight], [false, false])
  assert.equal(headline(r), 'Paid in December. Counted in January.')
  assert.equal(explain(r), 'In Toronto, the Dashboard files payments under January from 7:00 PM on Dec 31. Jo paid at 8:00 PM on Dec 31, so it counts in January.')
  assert.equal(meaning(r), 'It’s January on the server’s clock, so “this month” means January, with payments sorted by UTC.')
})

test('the month starts at exactly midnight UTC', () => {
  assert.deepEqual(run('America.Toronto,u,x,27.40').bank, { [DECEMBER]:6000, [JANUARY]:0 })
  assert.deepEqual(run('America.Toronto,u,x,28.40').bank, { [DECEMBER]:0, [JANUARY]:6000 })
})

test('a retry across the line puts one payment in each month, and key A stops it', () => {
  const r = run(EXAMPLES['One each month'])
  assert.deepEqual(r.bank, { [DECEMBER]:6000, [JANUARY]:6000 })
  assert.deepEqual(r.jo, { [DECEMBER]:12000, [JANUARY]:0 })
  assert.equal(r.summary.change, 0)
  assert.equal(headline(r), 'Paid twice. One in each month.')
  assert.equal(headline(run('America.Toronto,u,_,32.34.36')), 'Paid twice. Both in January.')
  assert.match(explain(run('America.Toronto,u,_,32.128.129')), /at 8:00 PM on Dec 31 and again at 8:00 PM on Jan 1/)
  const copy = run('America.Toronto,u,A,27.29.32')
  assert.deepEqual(copy.events.map(e => [e.status, e.ref]), [['paid',1], ['repeat',1]])
  assert.deepEqual(copy.bank, { [DECEMBER]:6000, [JANUARY]:0 })
  assert.match(explain(copy), /copy of receipt #1, which keeps the first date/)
})

test('a server on Jo’s time splits the chart from the Dashboard', () => {
  const r = run(EXAMPLES['Two answers'])
  assert.deepEqual([r.summary, r.chart], [{ month:DECEMBER, spending:0, change:0 }, { [DECEMBER]:6000 }])
  assert.deepEqual([r.dashboardRight, r.chartRight], [false, true])
  assert.equal(headline(r), 'One bank. Two answers.')
  assert.match(meaning(r), /^It’s December on the server’s clock/)
  // London is on UTC at New Year, so nothing disagrees there.
  const london = run('Europe.London,h,_,47.48.49')
  assert.deepEqual([london.dashboardRight, london.chartRight], [true, true])
})

test('the Dashboard can start January while Jo is still in December', () => {
  const r = run(EXAMPLES['Empty month'])
  assert.deepEqual(r.summary, { month:JANUARY, spending:0, change:-100 })
  assert.equal(headline(r), 'Jo is in December. The Dashboard isn’t.')
  assert.equal(headline(run('Asia.Tokyo,u,x,80.83')), 'Paid in January. Counted in December.')
})

test('dates read as the Transactions page prints them in Jo’s time zone', () => {
  const before = process.env.TZ
  try {
    for (const zone of [...Object.keys(CITIES), 'Asia/Kathmandu']) {
      process.env.TZ = zone
      for (const slot of [0, 27, 47, MIDNIGHT, 95, LAST - 2]) {
        const at = new Date(trackMonths({ zone, server:'u', retry:'x', times:[slot, slot + 1] }).events[0].minute * 60000)
        const hour = at.getHours()
        assert.equal(listed(slot), ['Jan','Dec'][+(at.getMonth() === 11)]+' '+String(at.getDate()).padStart(2, '0')+', '+at.getFullYear()+' • '
          +(hour % 12 || 12)+':'+String(at.getMinutes()).padStart(2, '0')+(hour < 12 ? ' AM' : ' PM'))
      }
    }
  } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
  }
})

test('every time zone keeps the money, the link and the months consistent', () => {
  for (const zone of [...Intl.supportedValuesOf('timeZone'), 'Etc/GMT+12']) {
    const offset = offsetOf(zone)
    assert.notEqual(offset, null, zone)
    for (const server of ['u','h']) for (const retry of ['x','_','A']) for (const [pay, again, look] of [[0,1,2], [20,60,90], [47,48,49], [103,104,LAST]]) {
      const settings = { zone, server, retry, times:retry === 'x' ? [pay, look] : [pay, again, look] }, r = trackMonths(settings)
      assert.deepEqual(readMonths(r.path.slice(6)), settings)
      const spent = r.payments.length * 6000
      assert.equal(r.balance, OPENING - spent)
      for (const side of [r.jo, r.bank, r.chart]) assert.equal(Object.values(side).reduce((a, b) => a + b, 0), spent)
      // The chart uses UTC on a UTC server and Jo's midnight on a server in Jo's zone.
      const cut = server === 'u' ? r.bank : r.jo
      for (const month of [DECEMBER, JANUARY]) assert.equal(r.chart[month] ?? 0, cut[month])
      assert.equal(r.summary.spending, r.bank[r.summary.month])
      assert.ok(headline(r) && explain(r))
    }
  }
})

test('moving a step pushes the others along and stays on the timeline', () => {
  assert.deepEqual(place([32,34,36], 0, 40), [40,41,42])
  assert.deepEqual(place([32,34,36], 2, 10), [8,9,10])
  assert.deepEqual(place([32,34,36], 0, 999), [LAST - 2, LAST - 1, LAST])
  assert.deepEqual(place([32,34,36], 2, -5), [0,1,2])
  // Without a retry, the look can sit right after the payment.
  assert.deepEqual(place([27,29], 1, 28), [27,28])
  assert.deepEqual(place([27,28], 0, LAST), [LAST - 1, LAST])
})

test('turning the retry on finds room for it', () => {
  const from = times => withRetry({ zone:'Asia/Tokyo', server:'u', retry:'x', times }, '_').times
  assert.deepEqual(from([32,36]), [32,34,36])
  assert.deepEqual(from([32,34]), [32,33,34])
  assert.deepEqual(from([32,33]), [32,33,34])
  assert.deepEqual(from([LAST - 1, LAST]), [LAST - 2, LAST - 1, LAST])
  assert.deepEqual(withRetry({ ...readMonths(EXAMPLES['One each month']) }, 'x').times, [27,32])
})

test('invalid links fall back to the example', () => {
  for (const code of ['', 'Mars.Olympus,u,x,1.2', 'America.Toronto,z,x,1.2', 'America.Toronto,u,B,1.2.3', 'America.Toronto,u,x,3.2.4',
    'America.Toronto,u,x,1.144', 'America.Toronto,u,x,2.1', 'America.Toronto,u,x,1', 'America.Toronto,u,_,1.2', 'America.Toronto,u,_,1.2.144', 'America.Toronto");x(",u,x,1.2', '+05:30,u,x,1.2']) {
    assert.deepEqual(readMonths(code), readMonths(), code)
  }
  assert.throws(() => trackMonths({ ...readMonths(), times:[2,1] }))
})

test('the analytics test sets the server’s zone and replays each instant', () => {
  const java = monthsJunit([run(EXAMPLES['One each month']), run('Asia.Tokyo,h,A,80.82.83')], 'a'.repeat(40))
  for (const line of ['open(0);', 'pay("2026-12-31T23:45:00Z", 6000, 44000, 6000);', 'pay("2027-01-01T00:15:00Z", 6000, 38000, 12000);',
    'look("2027-01-01T01:00:00Z", "2027-01", 6000, "0", "2027-01", 6000, "2026-12", 6000);', 'open(540);',
    'look("2026-12-31T23:45:00Z", "2027-01", 0, "-100", "2027-01", 6000);']) assert.ok(java.includes(line), line)
  assert.equal(cityOf('Etc/GMT+12'), 'UTC−12')
  assert.match(java, /key A, copy of receipt #1, no new rows/)
  assert.throws(() => monthsJunit([run()], 'main'))
})

test('the build stops when FinanceFlow changes how it picks a month', () => {
  const files = monthFiles()
  assert.ok(monthMethods(files))
  const plain = { path:'backend/analytics-service/src/main/java/A.java', text:'// The server clock follows the time_zone of the host.\nclass A {}' }
  assert.ok(monthMethods({ ...files, settings:[...files.settings, plain] }))
  // Comments and colours don't change an answer.
  assert.ok(monthMethods({ ...files, schema:files.schema.replace('CREATE TABLE IF NOT EXISTS transactions (', '/* server clock */ $&'),
    repository:files.repository.replace(/    BigDecimal getTotalSpendingForUser/, '    // One user\n$&'), dashboard:files.dashboard.replaceAll('#ef4444', '#dc2626') }))
  const edits = {
    service:[['ZoneId.of("UTC")', 'ZoneId.of("America/Toronto")'], ['YearMonth.now()', 'YearMonth.now(DEFAULT_ZONE)'], ['LocalDate.now().minusMonths', 'LocalDate.now(DEFAULT_ZONE).minusMonths']],
    repository:[['EXTRACT(MONTH FROM t.created_at) as month', "EXTRACT(MONTH FROM t.created_at AT TIME ZONE 'UTC') as month"], ['r.userId <> a.userId', 'r.userId = a.userId'], ['t.createdAt < :endDate', 't.createdAt <= :endDate'],
      ['@Param("endDate") Instant endDate', '@Param("startDate") Instant endDate'],
      ["t.transaction_type = 'TRANSFER_OUT'", "t.transaction_type = 'TRANSFER_IN'"], ['WHERE a.user_id = :userId"', 'WHERE a.user_id = :userId AND t.amount > 100"']],
    dashboard:[['value={formatCurrency(totalExpenses)}', 'value={formatCurrency(totalIncome)}'], ['Math.abs(trend.percent)', 'Math.abs(trend.percent * 100)']],
    list:[['MMM dd, yyyy • h:mm a', 'MMM dd, yyyy']],
    schema:[['created_at TIMESTAMP WITH TIME ZONE', 'created_at TIMESTAMP']]
  }
  for (const [file, changes] of Object.entries(edits)) for (const [from, to] of changes) {
    assert.ok(files[file].includes(from), from)
    assert.throws(() => monthMethods({ ...files, [file]:files[file].replaceAll(from, to) }), /Review the Month end model/, to)
  }
  for (const text of ['TZ: America/Toronto', 'hibernate.jdbc.time_zone: UTC', '-Duser.timezone=UTC', "SET TIME ZONE 'UTC'", "connection-init-sql: SET SESSION TIME ZONE 'America/Toronto'", 'TimeZone.setDefault(zone);']) {
    assert.throws(() => monthMethods({ ...files, settings:[...files.settings, { path:'docker-compose.yml', text }] }), /A time zone setting in docker-compose\.yml/, text)
  }
})
