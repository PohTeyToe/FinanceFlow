// Locks plays two transfers against each other the way PostgreSQL's row locks do. Power cut already checks
// that a transfer is one transaction and which accounts it locks in which order. This checks what happens
// to a payment that has to wait: PostgreSQL's defaults, and nobody sends it again.
import { copyFileSync } from 'node:fs'
import { checkPower, powerFiles, uncomment } from './power.mjs'

export function checkLocks(files) {
  checkPower(files)
  const stop = what => { throw Error(what+' changed. Review the Locks model.') }
  const { code, settings, compose, schema } = files
  const odd = [...code, ...settings, { path:'docker-compose.yml', text:compose }, { path:'init-db.sql', text:schema }].filter(({ text }) =>
    /isolation|serializable|repeatable.?read|(lock|deadlock|statement|transaction|idle_in_transaction_session|query|default|socket)[._-]?timeout|@Transactional\([^)]*timeout|QueryHint|NOWAIT|SKIP.?LOCKED|LOCK TABLE|@Retry|RetryTemplate|LockException|LockingFailure|ConcurrencyFailure|DataAccessException/i.test(uncomment(text)))
  if (odd.length) stop('How long a payment waits, or what happens then, in '+odd.map(file => file.path).join(', '))
  // A cancelled payment falls through to the last handler.
  const handler = uncomment(code.find(file => file.path.endsWith('/exception/GlobalExceptionHandler.java'))?.text ?? '').replace(/\s+/g, '')
  if (!/@ExceptionHandler\(Exception\.class\)publicResponseEntity<Map<String,Object>>handleGenericException\(Exceptionex\)\{(log\.\w+\(("[^"]*"|[^";])*\);)*returnbuildErrorResponse\(HttpStatus\.INTERNAL_SERVER_ERROR,"[^"]*"\);\}/.test(handler)
      || /ExceptionHandler\((Runtime|Persistence|Hibernate|NestedRuntime|TransactionSystem|Transient)/.test(handler)) stop('The answer to a cancelled payment')
}

export function prepareLocks(output) {
  checkLocks(powerFiles())
  copyFileSync('Crossing.java', output+'Crossing.java')
}
