// Does a payment API pay twice? One file, no packages: node retry-check.mjs retry-check.json
// From FinanceFlow's Retry Machine, https://pohteytoe.github.io/FinanceFlow/#tester
import { readFileSync, statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import { CHECKS, FIXES, SAYS, TAPS, judge, read } from '../src/tester-rules.js'
import { SAMPLE, another, isHere, pick, place, readJson, readSettings } from '../src/tester-settings.js'

const ROUNDS = 5, LONGEST = 256 * 1024, SITE = 'https://pohteytoe.github.io/FinanceFlow/#tester/'
const HELP = `node retry-check.mjs settings.json [--test-server] [--show-answers] [--json]
node retry-check.mjs --sample > settings.json

Sends small payments to a test API with the same key, one after the other, ${TAPS} at once and with
twice the amount, and says whether any of them paid twice.

--test-server   The API isn't on this computer, and no real money can move there.
--show-answers  Also show what the API said when something went wrong. It might repeat your sign-in.
--json          Print the result as JSON.
--sample        Print settings to start from. \${TOKEN} in a header comes from the environment.

Exit 0: all three are fine. 1: at least one isn't. 2: it couldn't tell.`

/** From here on, nothing new can be decided. */
class Stop extends Error {}
const quote = (text, length = 300) => String(text).slice(0, length * 4).replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, length)

// Numbers stay as the API wrote them. Two long receipt numbers must not round to the same one.
const parse = text => JSON.parse(text, (_, value, context) => typeof value === 'number' ? context.source : value)

// Everything that waits for the other side goes through here. It ends after the timeout, whatever they do.
// Not fetch: that sends a payment again by itself after a 421. Each request gets its own connection, so five at once
// don't wait for one that's already open.
async function call(url, { method = 'GET', headers, body }, timeout) {
  const signal = AbortSignal.timeout(timeout * 1000)
  try {
    const response = await new Promise((answer, fail) => {
      const request = (url.startsWith('https:') ? https : http).request(url, { method, agent:false, signal })
      for (const [name, value] of Object.entries(headers)) request.setHeader(name, value)
      request.on('response', answer).on('error', fail).end(body)
    })
    const chunks = []
    let size = 0
    for await (const chunk of response) {
      if ((size += chunk.length) > LONGEST) return { status:0, why:'The answer is over 256 KB.' }
      chunks.push(chunk)
    }
    const text = Buffer.concat(chunks).toString()
    let json
    try { json = parse(text) } catch { /* No receipt in there. */ }
    return { status:response.statusCode, text, json }
  } catch (error) {
    // Only names for what went wrong. A message can quote the request.
    return { status:0, why:signal.aborted ? 'No answer in '+timeout+' seconds.' : 'No answer ('+(error.code ?? error.name)+').' }
  }
}

// Money in hundred-millionths, so that cents add up on any balance.
function units(value) {
  const text = typeof value === 'string' ? value.trim() : '', [, sign, whole, part = ''] = /^(-?)(\d{1,30})(?:\.(\d{1,8})0*)?$/.exec(text) ?? []
  if (whole) return BigInt(sign+whole+part.padEnd(8, '0'))
  return /^-?\d(\.\d+)?[eE]\+?\d{1,2}$/.test(text) && Math.abs(Number(text)) < 1e15 ? units(Number(text).toFixed(8)) : null
}
const money = amount => (Number(amount) / 1e8).toString()
const size = amount => amount < 0n ? -amount : amount

export async function run(settings, say = () => {}, showAnswers = false) {
  const { url, method, headers, body, amount, timeout, settle } = settings
  const first = pick(body, amount), second = another(first)
  const told = ({ status, text, said = text && quote(text), why }) => (status ? 'HTTP '+status+'.' : why)+(showAnswers && said ? ' It said: '+said : '')
  const numbers = new Map(), plain = ({ status, receipt }) => ({ status, receipt })
  async function pay(key, value = first) {
    const inBody = settings.key.startsWith('body.')
    const filled = place(body, amount, value), sent = JSON.stringify(inBody ? place(filled, settings.key.slice(5), key) : filled)
    const { status, text, json, why } = await call(url, { method, body:sent,
      headers:{ 'Content-Type':'application/json', 'Content-Length':Buffer.byteLength(sent), ...headers, ...(!inBody && { [settings.key]:key }) } }, timeout)
    const found = pick(json, settings.receipt), receipt = typeof found === 'string' && found && found.length <= 1000 ? found : null
    if (receipt?.includes(key)) throw new Stop('At '+settings.receipt+' is the key it was sent. Choose the number of the payment.')
    // The report only needs to know which are the same.
    if (receipt !== null && !numbers.has(receipt)) numbers.set(receipt, numbers.size + 1)
    return { status, why, said:showAnswers && text ? quote(text) : '', receipt:receipt === null ? null : numbers.get(receipt) }
  }

  async function look() {
    const answer = await call(settings.balance.url, { headers }, timeout), value = units(pick(answer.json, settings.balance.at))
    if (answer.status !== 200 || value === null) throw new Stop('There’s no amount at '+settings.balance.at+' in the balance. '+told(answer))
    return value
  }
  // The balance can be late, and so can a second payment. It counts once nothing has moved for a while.
  let resting
  async function settled() {
    const start = Date.now()
    let value = await look(), since = Date.now()
    while (Date.now() - since < settle * 1000) {
      if (Date.now() - start > settle * 10_000) throw new Stop('The balance doesn’t stop moving. Use an account nobody else is using.')
      await new Promise(done => setTimeout(done, 250))
      const now = await look()
      if (now !== value) [value, since] = [now, Date.now()]
    }
    const gone = size(value - resting)
    resting = value
    return gone
  }

  // Two payments that should both go through, one at a time. If they look like one, no later answer means anything.
  if (settings.balance) resting = await look()
  const control = [], costs = []
  for (let i = 0; i < 2; i++) {
    const reply = await pay(randomUUID())
    control.push(reply)
    if (read(reply) !== 'receipt') {
      throw new Stop(reply.status >= 200 && reply.status < 300 ? 'It said yes, but there’s no receipt number at '+settings.receipt+' in the answer. '+told(reply)
        : 'A plain payment got no receipt. '+(read(reply) === 'no' ? '' : 'It may have paid anyway. ')+told(reply))
    }
    if (settings.balance) costs.push(await settled())
    if (costs[i] === 0n) throw new Stop('A payment went through and the balance didn’t change in '+settle+' seconds. Use the balance of the account that pays. If it’s slow, set settle higher.')
  }
  if (control[0].receipt === control[1].receipt) throw new Stop('Two payments with two keys got the same receipt number. Choose one that’s different for each payment.')
  const [each] = costs
  if (each !== costs[1]) throw new Stop('The first two payments moved the balance by '+money(each)+' and '+money(costs[1])+'. They have to be the same to count the others.')
  say('✓', 'Two payments of '+first+' with two keys', 'Two receipts'+(each ? ', and the balance moved by '+money(each)+' each time' : '')+'. So these checks can tell payments apart.')

  // How many payments that was. Anything that isn't a whole number of them can't be told.
  function count(check, gone, twice) {
    if (check === 'edit') return { [each]:1, [each + twice]:2, 0:0 }[gone] ?? null
    return gone % each === 0n ? Number(gone / each) : null
  }
  const sends = {
    again:async key => [await pay(key), await pay(key)],
    race:async key => [...await Promise.all(Array.from({ length:TAPS }, () => pay(key))), await pay(key)],
    edit:async key => [await pay(key), await pay(key, second)]
  }
  const counted = settings.balance ? 'money' : 'receipts', checks = []
  let stopped = ''
  for (const [check, { name }] of Object.entries(CHECKS)) {
    const rounds = []
    let moved = null, trouble = stopped, gone, proof, twice = each && 2n * each
    if (!stopped) try {
      for (let i = 0; i < (check === 'race' ? ROUNDS : 1); i++) rounds.push(await sends[check](randomUUID()))
      if (settings.balance) gone = await settled()
      if (check === 'edit') {
        // A no only says something about the key if the same payment works with a new one. Otherwise it could be
        // a limit, too little money or a sign-in that ran out.
        proof = await pay(randomUUID(), second)
        if (proof.receipt === null || read(proof) !== 'receipt' || rounds[0].some(reply => reply.receipt === proof.receipt)) trouble = 'With a new key, '+second+' didn’t work either. '+told(proof)
        else if (settings.balance) {
          const cost = await settled()
          if (cost > each && cost <= 2n * each) twice = cost
          else trouble = 'With a new key, '+second+' moved the balance by '+money(cost)+'. That doesn’t fit '+money(each)+' for '+first+'.'
        }
      }
    } catch (error) {
      if (!(error instanceof Stop)) throw error
      trouble = stopped = error.message
    }
    if (gone !== undefined) {
      moved = count(check, gone, twice)
      if (moved === null) trouble ||= 'The balance moved by '+money(gone)+', and that isn’t a whole number of payments of '+money(each)+'.'
      // Missing money may still be on its way. It would look like a second payment in the next check.
      if (moved === null || moved < rounds.length) stopped ||= 'An earlier check didn’t add up. If your balance is slow, set settle higher.'
    }
    // A double payment that showed stays one, whatever went wrong later. Nothing else is sure then.
    let letter = judge(check, rounds, moved)
    if (trouble && !'td'.includes(letter)) letter = 'b'
    const replies = rounds.flat(), find = (...kinds) => replies.find(reply => kinds.includes(read(reply)))
    const unclear = find('unclear') ?? find('broke', 'no') ?? (check === 'edit' ? replies[1] : undefined)
    const says = letter !== 'b' ? (SAYS[counted][check][letter] ?? SAYS.receipts[check][letter])
      : 'Can’t tell. '+(trouble || (unclear ? told(unclear) : moved !== null ? 'There’s a receipt, but not that much money moved.' : 'None of them got a receipt while the others were waiting.'))
    checks.push({ check, letter, says, fix:FIXES[check][letter], moved, rounds:rounds.map(round => round.map(plain)), ...(proof && { newKey:plain(proof) }),
      note:letter === 'd' && trouble || undefined, answers:unclear && letter !== 'k' && showAnswers ? told(unclear) : undefined })
  }
  for (const { check, letter, says, fix, note, rounds, answers } of checks) {
    const worst = rounds.find(replies => judge(check, [replies]) !== 'k') ?? rounds[0]
    say({ k:'✓', b:'?' }[letter] ?? '✕', CHECKS[check].name, says, note, letter !== 'k' && worst && 'Answers: '+worst.map(reply => reply.status || 'none').join(' '), letter !== 'b' && answers, fix && 'Fix: '+fix)
  }
  const result = checks.map(check => check.letter).join('')
  const sure = Object.values(CHECKS).every((check, i) => check[counted].includes(result[i]))
  return { result, counted, ...(sure && { link:SITE+counted+'.'+result }), control:control.map(plain), checks }
}

// The only way a secret gets in. The settings file holds just its name.
const fill = headers => Object.fromEntries(Object.entries(headers).map(([name, text]) => [name, text.replace(/\$\{(\w+)\}/g, (_, variable) => {
  if (!process.env[variable]) throw new Stop('Set '+variable+' in your environment first. The header '+name+' uses it.')
  const value = process.env[variable].trim()
  if (/[^\x20-\x7e]/.test(value)) throw new Stop(variable+' has a character that can’t go in a header.')
  return value
})]))

async function main(args) {
  const flags = ['--json','--show-answers','--test-server','--sample','--help'], file = args.find(arg => !arg.startsWith('--'))
  const unknown = args.find(arg => arg.startsWith('--') ? !flags.includes(arg) : arg !== file)
  if (unknown) throw new Stop('What’s '+quote(unknown, 60)+'? Try --help.')
  if (args.includes('--sample')) return console.log(JSON.stringify(SAMPLE, null, 2))
  if (args.includes('--help') || !file) {
    console.log(HELP)
    if (!file && !args.includes('--help')) process.exitCode = 2
    return
  }
  if (!JSON.rawJSON) throw new Stop('You need Node 22 or newer.')
  let settings
  try {
    if (statSync(file).size > LONGEST) throw Error('The settings file is over 256 KB.')
    // PowerShell writes UTF-16.
    const bytes = readFileSync(file), start = bytes.toString('hex', 0, 2)
    settings = readSettings(readJson(new TextDecoder({ fffe:'utf-16le', feff:'utf-16be' }[start] ?? 'utf-8').decode(bytes)))
  } catch (error) {
    throw new Stop(error instanceof SyntaxError ? quote(file)+' isn’t valid JSON.' : error.code === 'ENOENT' ? 'There’s no file called '+quote(file)+'.' : error.message)
  }
  settings.headers = fill(settings.headers)
  const away = [settings.url, settings.balance?.url].find(url => url && !isHere(url))
  if (away && !args.includes('--test-server')) {
    throw new Stop(new URL(away).host+' isn’t on this computer. This sends real requests to pay. If it’s a test system where no real money can move, add --test-server.')
  }
  const json = args.includes('--json'), count = 2 + 2 + ROUNDS * (TAPS + 1) + 3
  if (!json) console.log('Sending up to '+count+' payments of '+pick(settings.body, settings.amount)+' to '+new URL(settings.url).host+', the last two of twice that. Use an account nobody else is using.\n')
  const report = await run(settings, json ? undefined : (mark, name, ...lines) => console.log(mark+' '+name+lines.filter(Boolean).map(line => '\n  '+line).join('')+'\n'), args.includes('--show-answers'))
  if (json) console.log(JSON.stringify(report, null, 2))
  else {
    if (report.result[1] === 'k') console.log('Five at once is a race. Passing '+ROUNDS+' rounds makes a double payment unlikely, not impossible.')
    if (!settings.balance) console.log('It compared receipt numbers and didn’t see the money. Add a balance to your settings to count it.')
    else console.log('It waited until the balance had been still for '+settings.settle+' seconds. A payment later than that doesn’t show.')
    if (/[^k]/.test(report.result) && !args.includes('--show-answers')) console.log('Add --show-answers to see what the API said.')
    if (report.link) console.log('Share it: '+report.link+'\nThe link only says how each check went.')
  }
  if (report.result !== 'kkk') process.exitCode = /[^kb]/.test(report.result) ? 1 : 2
}

try { await main(process.argv.slice(2)) }
catch (error) {
  if (!(error instanceof Stop)) throw error
  if (process.argv.includes('--json')) console.log(JSON.stringify({ error:error.message }))
  else console.error(error.message)
  process.exitCode = 2
}
