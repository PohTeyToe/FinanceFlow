// Again presses FinanceFlow's buttons more than once. It runs account-service's own methods and auth-service's
// sign-up. Stop the build if one of them gains or loses what decides where a second tap ends.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { uncomment } from './power.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const account = 'backend/account-service/src/main/java/com/financeflow/account/'
const auth = 'backend/auth-service/src/main/java/com/financeflow/auth/'
const squeeze = text => uncomment(text).replace(/\s+/g, '')
const read = path => readFileSync(root+path, 'utf8').replaceAll('\r\n', '\n')

export function againFiles() {
  return {
    service:read(account+'service/AccountService.java'), controller:read(account+'controller/AccountController.java'),
    handler:read(account+'exception/GlobalExceptionHandler.java'),
    code:execFileSync('git', ['ls-files', '--', account], { cwd:root, encoding:'utf8' }).split('\n').filter(Boolean).map(path => ({ path, text:read(path) })),
    signUp:read(auth+'service/AuthService.java'), signUpHandler:read(auth+'exception/GlobalExceptionHandler.java'),
    signUpController:read(auth+'controller/AuthController.java'), schema:read('backend/init-db.sql'),
    page:read('frontend/src/pages/Accounts.tsx'), hooks:read('frontend/src/hooks/useAccounts.ts'), client:read('frontend/src/services/accountService.ts')
  }
}

export function checkAgain(files) {
  const stop = what => { throw Error(what+' changed. Review the Again model.') }
  const service = squeeze(files.service), controller = squeeze(files.controller), signUp = squeeze(files.signUp)
  // Each button is one transaction, and only its form and the account's id reach the service.
  for (const [name, mapping, takes] of [
    ['createAccount', '@PostMapping', '@Valid@RequestBodyCreateAccountRequestrequest,'],
    ['updateAccount', '@PutMapping("/{id}")', '@PathVariableUUIDid,@Valid@RequestBodyUpdateAccountRequestrequest,'],
    ['deactivateAccount', '@DeleteMapping("/{id}")', '@PathVariableUUIDid,']
  ]) {
    if (!new RegExp('@Transactionalpublic\\w+'+name+'\\(').test(service)) stop('The transaction around '+name)
    const at = controller.indexOf(name+'('+takes+'@AuthenticationPrincipalAuthenticatedUseruser)')
    if (at < 0 || !controller.slice(0, at).replace(/publicResponseEntity<\w+>$/, '').endsWith(mapping)) stop('What '+name+' is sent')
  }
  if (files.code.some(({ text }) => /idempoten|RequestHeader|@Retry|@Version|DataIntegrity|ConstraintViolation/i.test(uncomment(text)))) stop('How account-service tells two requests apart')
  // Two new accounts can only clash on a number the bank makes up itself.
  const schema = squeeze(files.schema), table = name => new RegExp('CREATETABLEIFNOTEXISTS'+name+'\\((.*?)\\);').exec(schema)?.[1] ?? ''
  const accounts = table('accounts')
  if (accounts.match(/UNIQUE/g)?.length !== 1 || !accounts.includes(',account_numberVARCHAR(20)NOTNULLUNIQUE,') || !table('users').includes(',emailVARCHAR(255)NOTNULLUNIQUE,')
      || /CREATEUNIQUEINDEX|ALTERTABLE(ONLY|IFEXISTS)*(accounts|users)|CREATE(ORREPLACE)?TRIGGER/i.test(schema)) stop('A rule on accounts or users')
  // The opening balance is written with the account, and no transaction goes with it.
  if (!service.includes('.balance(initialBalance)') || files.code.some(({ text }) => /TransactionRepository|TransactionClient|RestClient/.test(uncomment(text)))) stop('Where an opening deposit comes from')
  if (!squeeze(files.handler).includes('handleAccountNotFoundException(AccountNotFoundExceptionex,WebRequestrequest){returnbuildErrorResponse(HttpStatus.NOT_FOUND,"Accountnotfound",request);')) stop('The answer for a closed account')
  if (!signUp.includes('@TransactionalpublicAuthResponseregister(') || !signUp.includes('if(userRepository.existsByEmail(email)){thrownewUserAlreadyExistsException(email);}')
      || !squeeze(files.signUpController).includes('register(@Valid@RequestBodyRegisterRequestrequest)')
      || !squeeze(files.signUpHandler).includes('handleUserAlreadyExistsException(UserAlreadyExistsExceptionex,WebRequestrequest){returnbuildErrorResponse(HttpStatus.BAD_REQUEST,"Emailalreadyregistered",request);')) stop('What a second sign-up hears')
  // After no answer the form stays open with its button, and the list behind it stays as it was.
  const page = squeeze(files.page)
  for (const [call, dialog, text] of [['createAccount', 'Create', 'create'], ['updateAccount', 'Edit', 'update'], ['deleteAccount', 'Delete', 'deactivate']]) {
    if (!new RegExp('await'+call+'\\.mutateAsync\\([^;]*\\);set'+dialog+'DialogOpen\\(false\\);setSnackbar\\([^;]*\\);\\}catch\\{setSnackbar\\(\\{open:true,message:\'Failedto'+text+'account\',severity:\'error\'\\}\\);\\}\\};').test(page)) stop('What the app does when it can’t '+text+' an account')
  }
  if (/retry:|onError|onSettled/.test(squeeze(files.hooks))) stop('What the app does after a failed account request')
  const client = squeeze(files.client)
  for (const sent of ["api.post<Account>('/accounts',data)", 'api.put<Account>(`/accounts/${id}`,data)', 'api.delete(`/accounts/${id}`)']) if (!client.includes(sent)) stop('What the app sends')
}

export function prepareAgain(output) {
  const files = againFiles()
  checkAgain(files)
  const { service } = files
  // Every method from the first one a visitor can reach to the end of the class.
  const start = service.indexOf('    @Transactional(readOnly = true)\n    public List<AccountSummaryDto> listAccounts('), end = service.lastIndexOf('}')
  const open = service.indexOf('    public AccountDto createAccount(')
  if (start < 0 || open < start) throw Error('AccountService changed shape. Review the Again adapter.')
  const methods = service.slice(start, end).replace(/^    @Transactional.*\n/gm, '')
  // account-service has classes of the same names as transaction-service, so they get a folder of their own.
  const folder = output+'account/'
  mkdirSync(folder, { recursive:true })
  for (const path of ['model/Account', 'model/AccountType', 'dto/AccountDto', 'dto/AccountSummaryDto', 'dto/AccountBalanceResponse',
    'dto/CreateAccountRequest', 'dto/UpdateAccountRequest', 'exception/AccountNotFoundException']) {
    writeFileSync(folder+path.split('/')[1]+'.java', read(account+path+'.java')
      .replace('import java.util.UUID;', 'import press.UUID;').replace('import java.time.Instant;', 'import press.Instant;'))
  }
  writeFileSync(output+'Desk.java', readFileSync('again/Desk.java.in', 'utf8').replace('// ACCOUNT_SERVICE', () => methods))
  const line = index => service.slice(0, index).split('\n').length
  writeFileSync('target/again.json', JSON.stringify({
    service:account+'service/AccountService.java', start:line(open), end:line(service.indexOf('\n    }\n', open)) + 1
  }))
}
