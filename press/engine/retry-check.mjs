// Does a payment API pay twice? One file, no packages: node retry-check.mjs retry-check.json
// From FinanceFlow's Retry Machine, https://pohteytoe.github.io/FinanceFlow/#tester
import { readFileSync, statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { CHECKS, FIXES, SAYS, TAPS, judge } from '../src/tester-rules.js'
import { SAMPLE, another, isHere, pick, place, readSettings } from '../src/tester-settings.js'

const ROUNDS = 5, LONGEST = 1_000_000, SITE = 'https://pohteytoe.github.io/FinanceFlow/#tester/api.'
const HELP = `node retry-check.mjs settings.json [--test-server] [--json]
node retry-check.mjs --sample > settings.json

Sends small payments to a test API with the same key, one after the other, ${TAPS} at once and with
another amount, and says whether any of them moved money twice.

--test-server  The API isn't on this computer, and no real money can move there.
--json         Print the result as JSON.
--sample       Print settings to start from. \${TOKEN} in a header comes from the environment.

Exit 0: all three are fine. 1: at least one isn't. 2: it couldn't tell.`

/** Nothing was decided. */
class Stop extends Error {}
// Another program's words, safe to show in a terminal.
const quote = (text, length = 200) => String(text).replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, length)

// Everything that waits for the other side goes through here. It ends after the timeout, whatever they do.
async function call(url, options, timeout) {
  try {
    const response = await fetch(url, { ...options, redirect:'manual', signal:AbortSignal.timeout(timeout * 1000) })
    const chunks = []
    let size = 0
    if (response.body) for await (const chunk of response.body) {
      if ((size += chunk.length) > LONGEST) throw Error('The answer is over 1 MB.')
      chunks.push(chunk)
    }
    const text = Buffer.concat(chunks).toString()
    let json
    try { json = JSON.parse(text) } catch { /* No receipt in there. */ }
    return { status:response.status, text, json }
  } catch (error) {
    return { status:0, text:error.name === 'TimeoutError' ? 'No answer in '+timeout+' seconds.' : error.cause?.message || error.cause?.code || error.message }
  }
}
const told = ({ status, text }) => (status ? 'HTTP '+status+(text ? ': '+quote(text) : '') : quote(text))

export async function run(settings, say = () => {}) {
  const { url, method, headers, body, amount, timeout } = settings
  const first = pick(body, amount), second = another(first)
  async function pay(key, value = first) {
    const inBody = settings.key.startsWith('body.')
    const filled = place(body, amount, value), sent = inBody ? place(filled, settings.key.slice(5), key) : filled
    const answer = await call(url, { method, body:JSON.stringify(sent),
      headers:{ 'Content-Type':'application/json', ...headers, ...(!inBody && { [settings.key]:key }) } }, timeout)
    const found = answer.status >= 200 && answer.status < 300 ? pick(answer.json, settings.receipt) : undefined
    const receipt = typeof found === 'string' && found || typeof found === 'number' ? String(found) : null
    return { ...answer, receipt }
  }
  async function balance() {
    const answer = await call(settings.balance.url, { headers }, timeout), value = pick(answer.json, settings.balance.at)
    const number = typeof value === 'string' && value.trim() ? Number(value) : value
    if (answer.status !== 200 || typeof number !== 'number' || !Number.isFinite(number)) {
      throw new Stop('There’s no number at '+settings.balance.at+' in the balance. '+told(answer))
    }
    return number
  }
  // What one payment takes from the balance, fees included. The first check finds out.
  let each = 0
  // Send some payments, then see how much money went. A balance can lag behind its receipts, so give it five
  // seconds. If that changed nothing, the numbers really differ, and the later checks wait less.
  let patience = 5000
  async function watch(send) {
    if (!settings.balance) return { replies:await send(), moved:null }
    const before = await balance(), replies = await send()
    const receipts = new Set(replies.map(reply => reply.receipt).filter(receipt => receipt !== null)).size
    const until = Date.now() + patience
    let gone = Math.abs(await balance() - before)
    while (gone < receipts * (each || first) - 1e-6 && Date.now() < until) {
      await new Promise(done => setTimeout(done, 250))
      gone = Math.abs(await balance() - before)
      if (Date.now() >= until) patience = 1000
    }
    return { replies, gone }
  }

  // Two payments that should both go through. If they look like one, no later answer means anything.
  const control = await watch(async () => [await pay(randomUUID()), await pay(randomUUID())])
  const failed = control.replies.find(reply => reply.receipt === null)
  if (failed) {
    throw new Stop(failed.status >= 200 && failed.status < 300 ? 'The payment went out, but there’s no receipt number at '+settings.receipt+' in the answer. '+told(failed)
      : 'A plain payment didn’t go through. '+told(failed))
  }
  if (control.replies[0].receipt === control.replies[1].receipt) throw new Stop('Two payments with two keys got the same receipt number. Choose one that’s different for each payment.')
  if (control.gone !== undefined) {
    each = control.gone / 2
    if (!each) throw new Stop('Two payments went through and the balance didn’t change. Use the balance of the account that pays.')
  }
  say('✓', 'Two payments with two keys', 'Two receipts'+(each ? ', and the balance moved' : '')+'. So these checks can tell them apart.')

  const sends = {
    again:key => async () => [await pay(key), await pay(key)],
    race:key => async () => [...await Promise.all(Array.from({ length:TAPS }, () => pay(key))), await pay(key)],
    edit:key => async () => [await pay(key), await pay(key, second)]
  }
  const checks = []
  for (const [check, { name }] of Object.entries(CHECKS)) {
    const rounds = []
    for (let i = 0; i < (check === 'race' ? ROUNDS : 1); i++) {
      const { replies, moved, gone } = await watch(sends[check](randomUUID()))
      // With another amount, anything beyond the first payment is a second one.
      const times = gone === undefined ? moved : check === 'edit' ? (gone < each / 2 ? 0 : gone > each * 1.000001 ? 2 : 1) : Math.round(gone / each)
      rounds.push({ letter:judge(check, replies, times), replies, moved:times })
    }
    // The worst round counts. Twice is twice, even once.
    const worst = ['t','b','e','m','n','k'].map(letter => rounds.find(round => round.letter === letter)).find(Boolean)
    const { letter } = worst, same = rounds.filter(round => round.letter === letter).length
    const silent = worst.replies.find(reply => reply.receipt === null)
    const says = letter === 'b' ? 'Can’t tell. '+(silent ? told(silent) : 'There’s a receipt, but the balance didn’t move.')
      : SAYS[check][letter]+(rounds.length > 1 && letter !== 'k' ? ' That was '+same+' of '+rounds.length+' rounds.' : '')
    checks.push({ check, letter, says, ...(FIXES[check][letter] && { fix:FIXES[check][letter] }), moved:worst.moved,
      replies:worst.replies.map(({ status, receipt }) => ({ status, receipt })) })
    say({ k:'✓', b:'?' }[letter] ?? '✕', name, says, letter !== 'k' && 'Answers: '+worst.replies.map(reply => reply.status || 'none').join(' '),
      FIXES[check][letter] && 'Fix: '+FIXES[check][letter])
  }
  const result = checks.map(check => check.letter).join('')
  return { result, ...(!result.includes('b') && { link:SITE+result }), checks }
}

// The only way a secret gets in. The settings file holds just its name.
const fill = headers => Object.fromEntries(Object.entries(headers).map(([name, text]) => [name, text.replace(/\$\{(\w+)\}/g, (_, variable) => {
  if (!process.env[variable]) throw new Stop('Set '+variable+' in your environment first. The header '+name+' uses it.')
  const value = process.env[variable].trim()
  // fetch would quote the whole value in its complaint.
  if (/[^\x20-\x7e]/.test(value)) throw new Stop(variable+' has a character that can’t go in a header.')
  return value
})]))

async function main(args) {
  const flags = ['--json','--test-server','--sample','--help'], file = args.find(arg => !arg.startsWith('--'))
  const unknown = args.find(arg => arg.startsWith('--') ? !flags.includes(arg) : arg !== file)
  if (unknown) throw new Stop('What’s '+quote(unknown, 60)+'? Try --help.')
  if (args.includes('--sample')) return console.log(JSON.stringify(SAMPLE, null, 2))
  if (args.includes('--help') || !file) {
    console.log(HELP)
    if (!file && !args.includes('--help')) process.exitCode = 2
    return
  }
  let settings
  try {
    if (statSync(file).size > LONGEST) throw Error('The settings file is over 1 MB.')
    settings = readSettings(JSON.parse(readFileSync(file, 'utf8')))
  } catch (error) {
    throw new Stop(error instanceof SyntaxError ? quote(file)+' isn’t valid JSON.' : error.code === 'ENOENT' ? 'There’s no file called '+quote(file)+'.' : error.message)
  }
  settings.headers = fill(settings.headers)
  const away = [settings.url, settings.balance?.url].find(url => url && !isHere(url))
  if (away && !args.includes('--test-server')) {
    throw new Stop(new URL(away).host+' isn’t on this computer. This sends real requests to pay. If it’s a test system where no real money can move, add --test-server.')
  }
  const json = args.includes('--json'), count = 2 + 2 + ROUNDS * (TAPS + 1) + 2
  if (!json) console.log('Sending up to '+count+' payments of '+pick(settings.body, settings.amount)+' to '+new URL(settings.url).host+'. Use an account nobody else is using.\n')
  const report = await run(settings, json ? undefined : (mark, name, ...lines) => console.log(mark+' '+name+lines.filter(Boolean).map(line => '\n  '+line).join('')+'\n'))
  if (json) console.log(JSON.stringify(report, null, 2))
  else {
    if (report.result[1] === 'k') console.log('Five at once is a race. Passing '+ROUNDS+' rounds makes a double payment unlikely, not impossible.')
    if (!settings.balance) console.log('It counted receipt numbers. Add a balance to your settings to count the money too.')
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
