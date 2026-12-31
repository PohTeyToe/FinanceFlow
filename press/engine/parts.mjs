// Parts takes out the three things that keep one key from paying twice. Locks already checks that nobody
// retries a payment or explains a database error. This checks the three parts and the order they come in.
import { copyFileSync } from 'node:fs'
import { checkLocks } from './locks.mjs'
import { powerFiles, uncomment } from './power.mjs'

const squeeze = text => uncomment(text).replace(/\s+/g, '')

export function checkParts(files) {
  checkLocks(files)
  const stop = what => { throw Error(what+' changed. Review the Parts model.') }
  const { service, code, schema, settings } = files
  const file = path => squeeze(code.find(file => file.path.endsWith(path))?.text ?? '')
  // The lock on the key comes first, then the search. A receipt ends it there.
  if (!squeeze(service).includes(squeeze(`private Optional<TransactionDto> lockAndFindDecision(MoneyMove request, String scopedKey) {
      transactionRepository.lockRequest(Long.parseUnsignedLong(scopedKey, 0, 16, 16));
      var receipt = transactionRepository.findByIdempotencyKey(scopedKey);
      if (receipt.isPresent()) {
        requireSameRequest(request, MoneyMove.from(receipt.get()));
        return receipt.map(TransactionDto::fromEntity);
      }`))) stop('What the bank does first with a key')
  const repository = file('/repository/TransactionRepository.java')
  if (!repository.includes('@Query(value="SELECT1FROMpg_advisory_xact_lock(:key)",nativeQuery=true)intlockRequest(longkey);')) stop('The lock on a key')
  if (!repository.includes(';Optional<Transaction>findByIdempotencyKey(StringidempotencyKey);')) stop('The search for a receipt')
  // The rule stands in the schema the bank starts with. A refused row must not leave the balances changed or become an answer.
  const table = /CREATETABLEIFNOTEXISTStransactions\((.*?)\);/.exec(squeeze(schema))?.[1] ?? ''
  const scripts = [schema, ...settings.filter(file => file.path.endsWith('.sql')).map(file => file.text)]
  if (!table.includes(',idempotency_keyVARCHAR(64)UNIQUE,') || scripts.some(text => /ALTERTABLE(ONLY|IFEXISTS)*transactions|DROP(TABLE|INDEX|CONSTRAINT)/i.test(squeeze(text)))
      || !file('/model/Transaction.java').includes('@Column(name="idempotency_key",unique=true,length=64)privateStringidempotencyKey;')) stop('The rule against two payments with one key')
  const odd = code.filter(({ path, text }) => /DataIntegrity|ConstraintViolation|PersistenceException|DuplicateKey|SQLException|ON CONFLICT/i.test(uncomment(text))
    || /Transaction(Service|Controller)\.java$/.test(path) && /catch\s*\((?!AccountNotFoundException \| InsufficientFundsException \| IllegalArgumentException ex\)|NoSuchAlgorithmException )/.test(uncomment(text)))
  if (odd.length) stop('What happens to a refused row in '+odd.map(file => file.path).join(', '))
}

export function prepareParts(output) {
  checkParts(powerFiles())
  copyFileSync('Taps.java', output+'Taps.java')
}
