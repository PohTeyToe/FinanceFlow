import { desk, settle, signUps } from '../engine/target/machine.js'
import { OPENING, dollars, encode, readEvents } from './tape.js'

export const MAX_TAPS = 4
export const MAX_PAY = 10000 // Four of these still fit in the wallet.
// What could have happened to a tap that got no answer. From Jo's side all three look the same.
export const WORLDS = {
  never:['It never arrived', 'They never arrived'],
  lost:['The answer got lost', 'The answers got lost'],
  slow:['Still on its way', 'Still on their way']
}
// `press` is on the button. `look` is how Jo could find out first.
export const BUTTONS = {
  o:{ name:'Open account', press:'Open account', look:'Look at the accounts first' },
  p:{ name:'Pay', press:'Pay', look:'Look at the statement first' },
  s:{ name:'Sign up', press:'Sign up', look:'Try to sign in first' },
  c:{ name:'Close account', press:'Close account', look:'Look at the accounts first' },
  r:{ name:'Rename', press:'Save name', look:'Look at the accounts first' },
  // Jo wants something else by now, so there's nothing to look for.
  m:{ name:'Change of mind', press:'Save name' }
}
export const EXAMPLES = { o:'o10000', p:'pA6000', s:'s', c:'c', r:'r', m:'m' }

export function readAgain(code = '') {
  const match = /^(?:o(0|[1-9]\d{0,4})|p([A_])([1-9]\d{0,4})|([scrm])),([2-4])(l?)$/.exec(code)
  if (!match || match[3] > MAX_PAY || match[4] === 'm' && match[6]) return readAgain('o10000,2')
  const [, opening, key, paid, other, taps, look] = match
  return { act:other ?? (key ? 'p' : 'o'), amount:+(opening ?? paid ?? 0), key:key ?? 'A', taps:+taps, look:!!look }
}
const detail = ({ act, amount, key }) => act === 'o' ? 'o'+amount : act === 'p' ? 'p'+key+amount : act
export const againPath = settings => 'again/'+detail(settings)+','+settings.taps+(settings.look ? 'l' : '')

// What the nth tap asks for. Only a change of mind asks for something new at the end.
export const nameOn = ({ act, taps }, tap) => act === 'm' && tap === taps ? 'Trips' : 'Rent'

// The bank answers these taps in this order. Each answer comes with what Jo has after it.
export function serve(settings, order) {
  const { act, amount, key } = settings
  if (act === 'p') {
    if (!order.length) return [{ status:'start', paid:0, wallet:OPENING }]
    const tape = order.map(() => ({ amount, key }))
    return [{ status:'start', paid:0, wallet:OPENING }, ...readEvents(settle(OPENING, encode(tape)), tape).map(({ status, till, wallet }) => ({ status, paid:till / amount, wallet }))]
  }
  if (act === 's') {
    const replies = order.length ? signUps(order.map(() => 'U').join(',')).split(';') : []
    return [{ status:'start', logins:0 }, ...replies.map(reply => { const [status, logins] = reply.split(','); return { status, logins:+logins } })]
  }
  const replies = order.length ? desk(order.map(tap => act === 'o' ? 'O'+amount : act === 'c' ? 'X' : 'N'+nameOn(settings, tap)).join(','), act !== 'o').split(';') : []
  const start = act === 'o' ? [] : [{ name:'Savings', cents:0 }]
  return [{ status:'start', accounts:start }, ...replies.map(reply => {
    const [status, list] = reply.split(',')
    return { status, accounts:list ? list.split('+').map(row => { const [name, cents] = row.split(':'); return { name, cents:+cents } }) : [] }
  })]
}

// Jo wants one account, one payment, one login, no more account or the last name.
export function wanted(settings, { accounts, paid, logins }) {
  const { act, taps } = settings
  if (act === 'p') return paid === 1
  if (act === 's') return logins === 1
  if (act === 'o') return accounts.length === 1
  if (act === 'c') return accounts.length === 0
  return accounts.length === 1 && accounts[0].name === nameOn(settings, taps)
}

function lane(world, settings) {
  const { taps, look } = settings, early = Array.from({ length:taps - 1 }, (_, i) => i + 1)
  const first = serve(settings, [1])[1]
  // A look only helps with what's already there. Jo stops if the first tap did it.
  const stopped = look && world === 'lost' && wanted(settings, first)
  const order = stopped ? [1] : world === 'never' ? [taps] : world === 'lost' ? [...early, taps] : [taps, ...early]
  const [, ...replies] = serve(settings, order)
  const steps = order.map((tap, i) => ({ tap, ...replies[i], heard:tap === taps && !stopped }))
  return { world, order, stopped, steps, gone:world === 'never' ? early : [], looked:!look ? null : stopped ? 'there' : 'nothing',
    end:steps.at(-1), heard:steps.find(step => step.heard), ok:wanted(settings, steps.at(-1)) }
}

export function pressAgain(settings) {
  const { act, amount, key, taps, look } = settings
  if (!(act in BUTTONS) || !/^[A_]$/.test(key) || !Number.isInteger(taps) || taps < 2 || taps > MAX_TAPS || look && act === 'm'
      || !Number.isInteger(amount) || amount < (act === 'p' ? 1 : 0) || amount > (act === 'p' ? MAX_PAY : 99999)) throw RangeError('Invalid run')
  const lanes = Object.keys(WORLDS).map(world => lane(world, settings))
  return { settings:{ ...settings }, lanes, safe:lanes.every(lane => lane.ok), path:againPath(settings) }
}

// Every button pressed twice, without a look.
export const everyButton = () => Object.values(EXAMPLES).map(code => pressAgain(readAgain(code+',2')))
export const tally = runs => runs.length+' things Jo can do. '+runs.filter(run => run.safe).length+' are safe to try again.'

const refusals = { missing:'“Account not found”', taken:'“Email already registered”' }
export const times = n => ['never', 'once', 'twice'][n] ?? n+' times'

export function story({ settings:{ act, key, look, taps }, lanes, safe }) {
  const told = lanes.map(lane => refusals[lane.heard?.status]).find(Boolean)
  const most = Math.max(...lanes.map(({ end }) => end.accounts?.length ?? end.paid ?? 0))
  if (act === 'm') return { title:'The old name can win.', reason:'Jo changed Rent to Trips and heard it worked. If Rent was still on its way, it arrives last and takes over.' }
  if (!safe) {
    if (look) return { title:'Looking isn’t enough.', reason:'It helps if only the answer got lost. A request that’s still on its way isn’t there to see yet, so Jo taps again.' }
    return act === 'o' ? { title:'Not safe. Up to '+most+' accounts.', reason:'Nothing tells the bank these are the same request, so every tap that arrives opens another account.' }
      : { title:'Not safe. Jo can pay '+times(most)+'.', reason:'Without a retry key, nothing tells the bank these are the same payment.' }
  }
  if (told) return { title:'Safe, but it sounds like a no.', reason:act === 'c'
    ? 'An account closes only once. If an earlier tap did it, the last one hears '+told+'.'
    : 'The bank allows one login per email. If an earlier tap made it, the last one hears '+told+'.' }
  if (look && act !== 'p') return { title:'Safe to try again.', reason:act === 's' ? 'If only the answer got lost, Jo can already sign in, and stops. Otherwise the email still keeps it to one login.'
    : act === 'c' ? 'If only the answer got lost, Jo sees the account is gone, and stops. Otherwise it still closes only once.'
    : 'If only the answer got lost, Jo sees the new name, and stops. Otherwise, setting it again changes nothing.' }
  if (act === 'p') return { title:'Safe to try again.', reason:(taps === 2 ? 'Both' : 'All')+' taps carry the same retry key. The bank pays once and answers the others with a copy of the receipt.' }
  return { title:'Safe to try again.', reason:'Setting the same name again leaves the same name, however often it arrives.' }
}

// Where a lane ends, in words.
export function ending({ act, amount }, { accounts, paid, logins }) {
  if (act === 'p') return 'Paid '+times(paid)
  if (act === 's') return logins+(logins === 1 ? ' login' : ' logins')
  if (act === 'o') return accounts.length+(accounts.length === 1 ? ' account' : ' accounts')
  if (act === 'c') return accounts.length ? 'Still open' : 'Closed'
  return 'Named '+accounts[0].name
}
// The things Jo ends up with. Everything after the first is one too many.
export function belongings({ act, amount }, { accounts, paid, logins }) {
  if (act === 'p') return Array.from({ length:paid }, () => ['Cafe', dollars(amount)])
  if (act === 's') return Array.from({ length:logins }, () => ['Jo', 'Login'])
  return accounts.map(({ name, cents }) => [name, dollars(cents)])
}
export const replies = { paid:'Paid', repeat:'Copy', joined:'Signed up', taken:'Taken', opened:'Opened', closed:'Closed', missing:'Not found' }
