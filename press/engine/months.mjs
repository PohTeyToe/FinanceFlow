// Month end runs analytics-service's Dashboard summary and monthly trend in the browser.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const analytics = 'backend/analytics-service/src/main/java/com/financeflow/analytics/'
const service = analytics+'service/AnalyticsService.java'
const repository = analytics+'repository/TransactionRepository.java'
const list = 'frontend/src/components/TransactionList/TransactionList.tsx'

export function monthFiles() {
  const read = path => readFileSync(root+path, 'utf8').replaceAll('\r\n', '\n')
  const tracked = execFileSync('git', ['ls-files', '--', 'docker-compose.yml', 'backend/analytics-service/src/main',
    'backend/analytics-service/Dockerfile', 'backend/analytics-service/pom.xml', 'backend/init-db.sql'], { cwd:root, encoding:'utf8' }).split('\n').filter(Boolean)
  return {
    service:read(service), repository:read(repository), list:read(list), dashboard:read('frontend/src/pages/Dashboard.tsx'),
    schema:read('backend/init-db.sql'), transfers:read('backend/transaction-service/src/main/java/com/financeflow/transaction/model/Transaction.java'),
    settings:tracked.map(path => ({ path, text:read(path) }))
  }
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length
const squeeze = text => text.replace(/\s+/g, ' ').trim()
const stop = what => { throw Error(what+' changed. Review the Month end model.') }
// The adapter answers these queries by hand, so they have to say what it does.
const RULE = `(t.transactionType = '%' OR (t.transactionType = '%' AND " + NOT_OWN_TRANSFER + ")) "`
const rule = (type, transfer) => squeeze(RULE.replace('%', type).replace('%', transfer))
const PERIOD = "AND t.status = 'COMPLETED' AND t.createdAt >= :startDate AND t.createdAt < :endDate"
const MONTHLY = 'SELECT EXTRACT(YEAR FROM t.created_at) as year, EXTRACT(MONTH FROM t.created_at) as month, COALESCE(SUM('
const GROUP = `String SQL_MONTHLY_GROUP = """ AND t.status = 'COMPLETED' AND t.created_at >= :startDate GROUP BY EXTRACT(YEAR FROM t.created_at), EXTRACT(MONTH FROM t.created_at) ORDER BY year DESC, month DESC """;`
// Anything that could move the server or its database session off the container's clock.
const zoneSetting = /time_?zone(?!\.)|\bTZ\b|set\s+time\s+zone|at\s+time\s+zone|\bClock\b|ZoneOffset|systemDefault/i

export function monthMethods(files) {
  const { service, repository } = files
  const slice = name => {
    const start = service.indexOf(name), end = service.indexOf('\n    }\n', start) + 7
    if (start < 0 || end < 7) stop(name)
    return { start, end, text:service.slice(start, end) }
  }
  const zone = /^    private static final ZoneId DEFAULT_ZONE = ZoneId\.of\("UTC"\);\n/m.exec(service) ?? stop('The month boundary')
  const summary = slice('    public AccountSummaryResponse getAccountSummary(')
  const trend = slice('    public MonthlyTrendResponse getMonthlyTrend(')
  const decimal = slice('    private BigDecimal toBigDecimal(')
  if (summary.text.split('YearMonth.now()').length !== 2 || trend.text.split('LocalDate.now()').length !== 2
      || /\.now\(\)/.test((summary.text+trend.text).replace('YearMonth.now()', '').replace('LocalDate.now()', ''))) stop('How the current month is picked')
  const queries = squeeze(repository)
  const total = name => new RegExp(`@Query\\("SELECT COALESCE\\(SUM\\(t\\.amount\\), 0\\)" \\+ FROM \\+ """ WHERE a\\.userId = :userId AND""" \\+ ${name} \\+ """ ([^"]+?) """\\) BigDecimal getTotal${name === 'SPENDING' ? 'Spending' : 'Income'}ForUser\\(`).exec(queries)?.[1]
  if (total('SPENDING') !== PERIOD || total('INCOME') !== PERIOD
      || !queries.includes('String NOT_OWN_TRANSFER = "(r.userId IS NULL OR r.userId <> a.userId)";')
      || !queries.includes('String SPENDING = " '+rule('WITHDRAWAL', 'TRANSFER_OUT')) || !queries.includes('String INCOME = " '+rule('DEPOSIT', 'TRANSFER_IN'))
      || !queries.includes(MONTHLY) || !queries.includes(GROUP)) stop('A monthly query')
  if (!/CREATE TABLE IF NOT EXISTS transactions \([^;]*\n    created_at TIMESTAMP WITH TIME ZONE/.test(files.schema)
      || !/@CreatedDate\n    @Column\(name = "created_at"[^)]*\)\n    private Instant createdAt;/.test(files.transfers)) stop('How a payment stores its time')
  const moved = files.settings.filter(({ path, text }) => path !== service && zoneSetting.test(text)).map(f => f.path)
  if (!files.settings.length || moved.length) stop('A time zone setting in '+(moved.join(', ') || 'no files'))
  if (!files.list.includes("format(new Date(transaction.createdAt), 'MMM dd, yyyy • h:mm a')")) stop('The date on the Transactions page')
  if (!files.dashboard.includes('title="Expenses This Month"') || !files.dashboard.includes('trend={spendingChangePercent !== 0 ?')) stop('The Dashboard’s expenses card')
  return { zone, summary, trend, decimal }
}

export function prepareMonths(output) {
  const files = monthFiles(), { zone, summary, trend, decimal } = monthMethods(files)
  for (const name of ['AccountSummaryResponse', 'AccountInfo', 'MonthlyTrendResponse', 'MonthlyData']) {
    writeFileSync(output+name+'.java', readFileSync(root+analytics+'dto/'+name+'.java', 'utf8').replace('import java.util.UUID;', 'import press.UUID;'))
  }
  const methods = [zone[0], summary.text, trend.text, decimal.text].join('\n').replace('YearMonth.now()', 'YearMonth.now(clock)').replace('LocalDate.now()', 'LocalDate.now(clock)')
  writeFileSync(output+'Months.java', readFileSync('months/Months.java.in', 'utf8').replace('// ANALYTICS_METHODS', () => methods))
  const sql = files.repository.indexOf('    String SQL_MONTHLY = """'), sqlEnd = files.repository.indexOf('"""', sql + 30)
  const date = files.list.indexOf("format(new Date(transaction.createdAt)")
  writeFileSync('target/months.json', JSON.stringify({
    service, summaryStart:lineOf(files.service, summary.start), summaryEnd:lineOf(files.service, summary.end) - 1,
    repository, sqlStart:lineOf(files.repository, sql), sqlEnd:lineOf(files.repository, sqlEnd),
    list, listLine:lineOf(files.list, date)
  }))
}
