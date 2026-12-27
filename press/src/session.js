import { authenticate, settle } from '../engine/target/machine.js'
import { OPENING, dollars, run } from './tape.js'
import auth from '../engine/target/auth.json' with { type: 'json' }

// Quarter hours after Jo signs in on the laptop at 9:00.
export const SLOT = 15
export const ACCESS = auth.accessMinutes / SLOT
export const LAST = 16
export const MAX_STEPS = 6
export const PRICE = 6000
export const DEVICES = { L:'laptop', P:'phone' }
export const ACTIONS = { p:'Pays the Cafe '+dollars(PRICE), c:'Opens Dashboard', r:'Reloads the page', i:'Signs in', o:'Signs out' }
// Moving to the Dashboard inside the app asks for the accounts, the summary and the latest
// transactions at once.
// A reload asks who's signed in first, alone.
export const requests = act => act === 'c' ? 3 : 1
export const EXAMPLES = {
  'Lost reply':'L5px,L6c,L7i,L8p,1',
  'Two devices':'P2i,L5c,L6i,P7r,P8i,1',
  'Lost phone':'P1i,L3o,P4p,P5p,1',
  'Old app':'L5c,L6p,0'
}
// The app's own words when a payment or a reload can't renew the sign-in.
export const SAYS = { payment:'We couldn’t renew your sign-in. Try again or sign in again.', reload:'We can’t verify your sign-in right now.' }
const DEFAULT = EXAMPLES['Lost reply']

export const clock = slot => (9 + Math.floor(slot * SLOT / 60))+':'+String(slot * SLOT % 60).padStart(2, '0')

export function readSession(code = '') {
  const parts = code.split(','), share = parts.pop()
  const steps = parts.map(part => /^([LP])([1-9]\d?)([pcrio])(x?)$/.exec(part))
    .map(m => m && { device:m[1], at:+m[2], act:m[3], lost:m[4] === 'x' })
  const settings = { steps, share:share === '1' }
  return /^[01]$/.test(share) && steps.every(Boolean) && valid(settings) ? settings : readSession(DEFAULT)
}

function valid({ steps, share }) {
  return typeof share === 'boolean' && steps.length >= 1 && steps.length <= MAX_STEPS && steps.every((s, i) =>
    s.device in DEVICES && s.act in ACTIONS && typeof s.lost === 'boolean'
    && Number.isInteger(s.at) && s.at > (i ? steps[i - 1].at : 0) && s.at <= LAST)
}

const encode = ({ steps, share }) => steps.map(s => s.device+s.at+s.act+(s.lost ? 'x' : '')).join(',')+','+(share ? 1 : 0)

// Each step replays every call to auth-service so far on the Java methods. "share" is today's app:
// one refresh at a time, and sending a payment never signs Jo out.
export function trackSession(settings) {
  if (!valid(settings)) throw RangeError('Invalid session steps')
  const tape = [], devices = { L:null, P:null }
  let payments = 0, kept = 0
  const call = (at, op) => {
    tape.push(at * SLOT+op)
    const [status, token, minutes, valid] = authenticate(tape.join(','), auth.accessMinutes, auth.refreshMinutes).split(';').at(-1).split(',')
    kept = +valid
    return { op, ok:status === 'ok', token:+token, until:at + minutes / SLOT }
  }
  const steps = [{ device:'L', at:0, act:'i', lost:false }, ...settings.steps].map(({ device, at, act, lost }) => {
    const held = devices[device], calls = []
    const send = op => { const reply = call(at, op); calls.push(reply); return reply }
    let status
    if (act === 'i') {
      const reply = send('I')
      devices[device] = { token:reply.token, until:reply.until }
      status = 'in'
    // Without tokens Jo is on the sign-in page. After a lost reload the page only offers to try again.
    } else if (!held || held.shut && act !== 'r') status = 'idle'
    else {
      status = 'ok'
      if (at >= held.until) {
        // Every request that comes back 401 offers the refresh token the app holds.
        const replies = Array.from({ length:settings.share ? 1 : requests(act) }, () => send('R'+held.token))
        const [first] = replies
        status = !first.ok ? 'refused' : replies.some(r => !r.ok) ? 'overlap' : lost ? 'lost' : 'swapped'
        // The Dashboard asks again by itself (React Query's one retry), which offers the used token.
        if (status === 'lost' && act === 'c' && send('R'+held.token).ok) throw Error('A used refresh token worked')
        // After a lost reply the app keeps the token it had. A reload can't tell who Jo is then: today
        // it says so, and before it showed the sign-in page. A refused refresh drops the tokens, except
        // that a payment today keeps them along with the form.
        const stays = act === 'p' && (status === 'lost' || status === 'refused' && settings.share)
        devices[device] = status === 'swapped' ? { token:first.token, until:first.until }
          : stays ? held : status === 'lost' && act === 'r' ? { ...held, shut:settings.share ? 'unsure' : 'login' } : null
      }
      if (devices[device] && act === 'o') {
        send('O')
        devices[device] = null
        status = 'out'
      }
    }
    const paid = act === 'p' && ['ok','swapped'].includes(status) ? ++payments : 0
    // Jo didn't ask for the sign-in page and wasn't on it yet.
    const away = tokens => !tokens || tokens.shut === 'login'
    const kicked = !'io'.includes(act) && !away(held) && away(devices[device])
    return { device, at, act, lost, status, calls, held, paid, kicked, today:settings.share, kept, checking:OPENING - payments * PRICE,
      refreshed:calls.some(c => c.op[0] === 'R'), devices:structuredClone(devices) }
  })
  // The payments that got past sign-in. Each one was answered, so the Transfer page gives the next a
  // new retry key. Different keys pay the same as none.
  const ledger = payments ? run(settle, Array.from({ length:payments }, () => ({ key:'_', amount:PRICE }))) : { paid:0, balance:OPENING }
  if (ledger.paid !== payments || ledger.balance !== steps.at(-1).checking) throw Error('The payments disagree with the ledger')
  return { settings, steps, payments, kicked:steps.filter(kicked), path:'session/'+encode(settings) }
}

export const kicked = step => step.kicked

// The step worth reading first: a surprise sign-out, a payment that couldn't renew the sign-in, or a
// device left with a dead refresh token.
export function notable({ steps }) {
  const index = steps.findIndex(s => kicked(s) || ['lost','refused'].includes(s.status) && s.act === 'p' || s.status === 'lost' && s.act === 'r' || s.status === 'ok' && s.kept !== s.held.token)
  return index < 0 ? steps.length - 1 : index
}

const count = (n, one) => n+' '+one+(n === 1 ? '' : 's')
export const headline = ({ kicked, payments }) => count(kicked.length, 'surprise sign-out')+'. '+count(payments, 'payment')+'.'

export function explain({ steps, settings }, index) {
  const step = steps[index], { device, act, held, status, calls, kept } = step
  const name = DEVICES[device], other = DEVICES[device === 'L' ? 'P' : 'L']
  const theirs = step.devices[device === 'L' ? 'P' : 'L']
  const before = index ? steps[index - 1].kept : 0
  const works = theirs && step.at < theirs.until ? ' The '+other+' keeps working until its access token runs out at '+clock(theirs.until)+'.' : ''
  const swap = calls.find(c => c.op[0] === 'R')
  const used = held && 'Refresh token #'+held.token+' is used up'
  const expired = held && 'The '+name+'’s access token ran out at '+clock(held.until)+'. '
  const unpaid = act === 'p' ? ' The payment never reached the transfer code, so nothing was paid.'
    : act === 'o' ? ' The sign-out itself never reached auth-service.' : ''
  if (status === 'idle') return held?.shut === 'unsure' ? 'The '+name+' only shows “'+SAYS.reload+'” and a Try again button, so nothing is sent.' : 'The '+name+' is on the sign-in page, so '+(act === 'p' ? 'no payment is sent.' : 'nothing is sent.')
  if (status === 'in') return 'Jo signs in on the '+name+' and gets refresh token #'+kept+'. auth-service keeps one per person'
    +(before ? ', so #'+before+' is gone.' : '.')+works
  if (status === 'out') return (swap ? expired+'The app gets a new one just to sign out. ' : '')
    +'Jo signs out on the '+name+' and auth-service revokes the refresh token.'+works
  if (status === 'ok') return 'The '+name+'’s access token is good until '+clock(held.until)+', so '
    +(act === 'p' ? 'the payment goes through.' : 'the page loads.')
    +(kept === held.token ? '' : ' Its refresh token #'+held.token+' is already dead, but no service looks at it while the access token works.')
  if (status === 'swapped') return expired+'The app trades refresh token #'+held.token+' for #'+swap.token
    +(act === 'p' ? ', then sends the payment again. The first try was turned away at the door, so Jo pays once.'
      : act === 'c' && settings.share ? '. All three requests wait for that one refresh.' : ' and carries on.')
  if (status === 'lost') return expired+'auth-service swaps refresh token #'+held.token+' for #'+swap.token
    +', but the reply is lost. '+(act === 'p' && step.today ? 'The app keeps Jo’s form and says “'+SAYS.payment+'”'+unpaid+' '+used+', so only signing in again helps.'
      : act === 'p' ? 'The app keeps #'+held.token+' and says the bank didn’t answer.'+unpaid+' '+used+', so the next try signs Jo out.'
      : act === 'r' && step.today ? 'The app can’t tell who Jo is. It says “'+SAYS.reload+'” '+used+', so trying again leads to the sign-in page.'
      : act === 'r' ? 'The app can’t tell who Jo is, so it shows the sign-in page. '+used+', so another reload won’t help.'
      : act === 'c' ? 'The Dashboard asks again by itself. '+used+', so the app shows the sign-in page.'
      : 'The app signs Jo out here anyway.'+unpaid)
  if (status === 'overlap') return expired+'The Dashboard sends three requests at once, so the app offers refresh token #'+held.token
    +' three times. The first gets #'+swap.token+(step.lost ? ', but that reply is lost' : '')+'. The others are refused, so the app drops its tokens and shows the sign-in page.'
  return expired+'The app offers refresh token #'+held.token+', but auth-service '
    +(before ? 'only keeps #'+before : 'has no valid one for Jo')+'. '+(act === 'p' && step.today ? 'The app keeps Jo’s form and says “'+SAYS.payment+'”' : 'The app shows the sign-in page.')+unpaid
}
