// Does a payment API pay twice? One file, no packages: node retry-check.mjs retry-check.json
// From FinanceFlow's Retry Machine, https://pohteytoe.github.io/FinanceFlow/#tester
import { readFileSync, statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import { CHECKS, FIXES, SAYS, TAPS, judge, read, worst } from '../src/tester-rules.js'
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

async function whole(response) {
  const chunks = []
  let size = 0
  for await (const chunk of response) {
    if ((size += chunk.length) > LONGEST) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString()
}
// Everything that waits for the other side goes through here. It ends after the timeout, whatever they do.
// Not fetch: that sends a payment again by itself after a 421. Each request gets its own connection, so five at once
// don't wait for one that's already open.
async function call(url, { method = 'GET', headers, body }, timeout) {
  const stop = new AbortController()
  let timer
  const late = new Promise((_, fail) => { timer = setTimeout(() => { fail(Error()); stop.abort() }, timeout * 1000) })
  try {
    const response = await Promise.race([late, new Promise((answer, fail) => {
      const request = (url.startsWith('https:') ? https : http).request(url, { method, agent:false, signal:stop.signal })
      for (const [name, value] of Object.entries(headers)) request.setHeader(name, value)
      request.on('response', answer).on('error', fail).on('close', () => fail({ code:'closed' }))
        .on('upgrade', ({ statusCode }, socket) => { socket.destroy(); answer({ statusCode, async *[Symbol.asyncIterator]() {} }) }).end(body)
    })])
    const text = await Promise.race([late, whole(response)])
    if (text === null) return { status:0, why:'The answer is over 256 KB.' }
    let json
    try { json = parse(text) } catch { /* No receipt in there. */ }
    return { status:response.statusCode, text, json }
  } catch (error) {
    // Only names for what went wrong. A message can quote the request.
    return { status:0, why:stop.signal.aborted ? 'No answer in '+timeout+' seconds.' : 'No answer ('+(error.code ?? error.name)+').' }
  } finally { clearTimeout(timer) }
}

// Money in millionths, so that cents add up on any balance. A balance kept as 999.6999999999999 is 999.7.
function units(value) {
  const text = typeof value === 'string' ? value.trim() : '', [, sign, whole, part = ''] = /^(-?)(\d{1,30})(?:\.(\d{1,40}))?$/.exec(text) ?? []
  if (whole) {
    const amount = BigInt(whole+part.slice(0, 6).padEnd(6, '0')) + (part[6] >= '5' ? 1n : 0n)
    return sign ? -amount : amount
  }
  return /^-?\d(\.\d+)?[eE][+-]?\d{1,2}$/.test(text) && Math.abs(Number(text)) < 1e15 ? units(Number(text).toFixed(6)) : null
}
const money = amount => (Number(amount) / 1e6).toString()
const size = amount => amount < 0n ? -amount : amount

export async function run(settings, say = () => {}, showAnswers = false) {
  const { url, method, headers, body, amount, timeout, settle } = settings
  const first = pick(body, amount), second = another(first)
  const told = ({ status, text, said = text && quote(text), why }) => (status ? 'HTTP '+status+'.' : why)+(showAnswers && said ? ' It said: '+said : '')
  const owners = new Map(), letters = text => text.toLowerCase().replace(/[^a-z0-9]/g, ''), plain = ({ status, receipt }) => ({ status, receipt })
  // Once the receipt numbers turn out to say nothing, no answer does.
  let useless = ''
  async function pay(key, value = first) {
    const inBody = settings.key.startsWith('body.')
    const filled = place(body, amount, value), sent = JSON.stringify(inBody ? place(filled, settings.key.slice(5), key) : filled)
    const { status, text, json, why } = await call(url, { method, body:sent,
      headers:{ 'Content-Type':'application/json', 'Content-Length':Buffer.byteLength(sent), ...headers, ...(!inBody && { [settings.key]:key }) } }, timeout)
    const found = pick(json, settings.receipt), receipt = typeof found === 'string' && found && found.length <= 1000 ? found : null
    if (receipt !== null) {
      const [sent, got] = [letters(key), letters(receipt)]
      if (got.includes(sent) || got.length >= 8 && sent.includes(got)) useless ||= 'At '+settings.receipt+' is the key it was sent. Choose the number of the payment.'
      // The report only needs to know which are the same.
      if (!owners.has(receipt)) owners.set(receipt, { key, number:owners.size + 1 })
      if (owners.get(receipt).key !== key) useless ||= 'Two keys got the same receipt number. Choose one that’s different for each payment.'
    }
    return { status, why, said:showAnswers && text ? quote(text) : '', receipt:receipt === null ? null : owners.get(receipt).number }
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
      await new Promise(done => setTimeout(done, Math.min(250, settle * 250)))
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
        : 'A plain payment got no receipt. '+(read(reply) === 'no' || /ECONNREFUSED|ENOTFOUND/.test(reply.why) ? '' : 'It may have paid anyway. ')+told(reply))
    }
    if (useless) throw new Stop(useless)
    if (settings.balance) costs.push(await settled())
    if (costs[i] === 0n) throw new Stop('A payment went through and the balance didn’t change in '+settle+' seconds. Use the balance of the account that pays. If it’s slow, set settle higher.')
  }
  const [each] = costs
  if (each !== costs[1]) throw new Stop('The first two payments moved the balance by '+money(each)+' and '+money(costs[1])+'. They have to be the same to count the others.')
  say('✓', 'Two payments of '+first+' with two keys', 'Two receipts'+(each ? ', and the balance moved by '+money(each)+' each time' : '')+'. So these checks can tell payments apart.')

  // How many payments that was. Less than two and not one, such as a new fee, can't be told.
  const count = gone => gone >= 2n * each ? 2 : { [each]:1, 0:0 }[gone] ?? null
  // "Still working on it" right after an answer isn't the last word. It gets one more chance.
  async function afterwards(key, value) {
    const reply = await pay(key, value)
    if (read(reply) !== 'busy') return [reply]
    await new Promise(done => setTimeout(done, 500))
    return [reply, await pay(key, value)]
  }
  const sends = {
    again:async key => [await pay(key), ...await afterwards(key)],
    race:async key => [...await Promise.all(Array.from({ length:TAPS }, () => pay(key))), ...await afterwards(key)],
    edit:async key => [await pay(key), ...await afterwards(key, second)]
  }
  const counted = settings.balance ? 'money' : 'receipts', checks = []
  let stopped = ''
  for (const check of Object.keys(CHECKS)) {
    // Each key is judged by itself, and its money is counted before the next one starts.
    const rounds = []
    let trouble = stopped, proof
    try {
      for (let i = 0; i < (check === 'race' ? ROUNDS : 1) && !stopped; i++) {
        const round = { replies:await sends[check](randomUUID()), moved:null }
        rounds.push(round)
        if (useless) throw new Stop(useless)
        if (!settings.balance) continue
        const gone = await settled()
        round.moved = count(gone)
        // Missing money may still be on its way. It would look like a second payment next time.
        if (!round.moved) trouble = stopped = gone === 0n ? 'There’s a receipt, but no money moved in '+settle+' seconds. If your balance is slow, set settle higher.'
          : 'The balance moved by '+money(gone)+', and one payment is '+money(each)+'.'
      }
      if (check === 'edit' && !stopped) {
        // A no only says something about the key if the same payment works with a new one. Otherwise it could be
        // a limit, too little money or a sign-in that ran out.
        proof = await pay(randomUUID(), second)
        if (useless) throw new Stop(useless)
        if (read(proof) !== 'receipt') trouble = 'With a new key, '+second+' didn’t work either. '+told(proof)
        else if (settings.balance) {
          const cost = await settled()
          if (cost <= each || cost > 2n * each) trouble = 'With a new key, '+second+' moved the balance by '+money(cost)+'. That doesn’t fit '+money(each)+' for '+first+'.'
        }
      }
    } catch (error) {
      if (!(error instanceof Stop)) throw error
      trouble = stopped = error.message
    }
    checks.push({ check, rounds, trouble, proof })
  }
  for (const entry of checks) {
    const { check, rounds, trouble, proof } = entry
    const each = rounds.map(({ replies, moved }) => judge(check, replies, moved))
    let letter = worst(trouble || !each.length ? [...each, 'b'] : each)
    if (useless && letter !== 't') letter = 'b'
    const { replies } = rounds[each.indexOf(letter)] ?? rounds.at(-1) ?? { replies:[] }, find = (...kinds) => replies.find(reply => kinds.includes(read(reply)))
    const unclear = find('unclear') ?? find('broke', 'no') ?? (check === 'edit' ? replies.at(-1) : undefined)
    const says = letter !== 'b' ? (SAYS[counted][check][letter] ?? SAYS.receipts[check][letter])
      : 'Can’t tell. '+(useless || trouble || (unclear ? told(unclear) : 'None of them got a receipt while the others were waiting.'))
    const fix = FIXES[check][letter]
    say({ k:'✓', b:'?' }[letter] ?? '✕', CHECKS[check].name, says, 'td'.includes(letter) && trouble, letter !== 'k' && replies.length && 'Answers: '+replies.map(reply => reply.status || 'none').join(' '),
      !'kb'.includes(letter) && showAnswers && unclear && told(unclear), fix && 'Fix: '+fix)
    Object.assign(entry, { letter, says, fix, trouble:trouble || undefined, rounds:rounds.map(({ replies, moved }) => ({ moved, replies:replies.map(plain) })), proof:proof && plain(proof) })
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
  const json = args.includes('--json'), count = 2 + 3 + ROUNDS * (TAPS + 2) + 4
  if (!json) console.log('Sending up to '+count+' requests to pay '+pick(settings.body, settings.amount)+' or twice that to '+new URL(settings.url).host+'. Use an account nobody else is using.\n')
  const report = await run(settings, json ? undefined : (mark, name, ...lines) => console.log(mark+' '+name+lines.filter(Boolean).map(line => '\n  '+line).join('')+'\n'), args.includes('--show-answers'))
  if (json) console.log(JSON.stringify(report, null, 2))
  else {
    if (report.result[1] === 'k') console.log('Five at once is a race. Passing '+ROUNDS+' rounds makes a double payment unlikely, not impossible.')
    if (!settings.balance) console.log('It compared receipt numbers and didn’t see the money. Add a balance to your settings to count it.')
    else console.log('It waited until the balance had been still for '+settings.settle+' seconds. A payment later than that doesn’t show, or shows in the next check.')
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
