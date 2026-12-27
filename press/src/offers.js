import { decide } from '../engine/target/machine.js'
import { dollars } from './tape.js'
import facts from '../engine/target/offers.json' with { type: 'json' }

export const PRICE = 6000
export const TOP_UP = 10000
export const TTL = facts.ttlMinutes
export const MAX_STEPS = 8
export const MAX_OFFERS = 3
export const OPENINGS = [50000, 4000]
// What happens between FinanceFlow and the bank after a yes.
export const ANSWERS = { r:'Answered', x:'Answer lost', d:'Never arrives' }
export const EXAMPLES = {
  'Too late':'500,y1x,n1',
  'Yes again':'500,y1x,y1',
  'Two offers':'500,y1x,a,y2',
  'Money later':'40,y1,m,y1,a,y2'
}
const DEFAULT = EXAMPLES['Too late']

// Minutes after noon. Every tap takes one, waiting takes as long as an offer lasts.
export const clock = minutes => (12 + Math.floor(minutes / 60))+':'+String(minutes % 60).padStart(2, '0')
const length = step => step === 'w' ? TTL : 1

export function readOffers(code = '') {
  const [opening, ...steps] = code.split(',')
  const settings = { opening:Number(opening) * 100, steps }
  return /^\d+$/.test(opening) && valid(settings) ? settings : readOffers(DEFAULT)
}

function valid({ opening, steps }) {
  let offers = 1
  return OPENINGS.includes(opening) && steps.length <= MAX_STEPS && steps.every(step => {
    if (step === 'a') return ++offers <= MAX_OFFERS
    const [, offer] = /^(?:y([1-3])[xd]?|n([1-3]))$/.exec(step)?.filter(Boolean) ?? []
    return step === 'w' || step === 'm' || offer && +offer <= offers
  })
}

// Replays every tap so far on the assistant's Java methods and the Java transfers.
export function trackOffers(settings) {
  if (!valid(settings)) throw RangeError('Invalid offer steps')
  let now = 0
  const taps = settings.steps.map(step => ({ step, at:now += length(step) }))
  const tape = taps.filter(({ step }) => step !== 'w').map(({ step, at }) => at+step[0].toUpperCase()+step.slice(1)).join(',')
  const lines = decide(settings.opening, PRICE, TOP_UP, facts.limit, TTL * 60, tape).split('\n').map(line => {
    const [status, message, receipt, checking, cafe, states] = line.split('\t')
    return { status:+status, message, receipt, checking:+checking, cafe:+cafe, states:states.split(',') }
  })
  const made = [0], paidBy = [], refused = [], receipts = []
  let last = lines.shift()
  const view = at => last.states.map((state, i) => ({ number:i + 1, made:made[i], until:made[i] + TTL, paid:paidBy.includes(i + 1), refused:refused.includes(i + 1),
    // FinanceFlow only writes Expired when someone taps. Until then the row still says waiting.
    state:state === 'AWAITING_CONFIRMATION' && at >= made[i] + TTL ? 'EXPIRED' : state }))
  const steps = [{ op:'a', at:0, offer:1, status:0, message:'', checking:settings.opening, cafe:0, payments:0, refusals:0, saved:last.states, offers:view(0) }]
  for (const { step, at } of taps) {
    const op = step[0], before = last
    if (op !== 'w') last = lines.shift()
    if (op === 'a') made.push(at)
    const offer = op === 'a' ? made.length : +step[1] || 0
    const result = { op, at, offer, status:op === 'w' ? 0 : last.status, message:op === 'w' ? '' : last.message, checking:last.checking, cafe:last.cafe }
    if (op === 'y') {
      result.answer = step[2] ?? 'r'
      // A 409 or 410 means FinanceFlow never called the bank.
      result.bank = [409, 410].includes(last.status) ? 'none' : result.answer === 'd' ? 'never'
        : last.cafe > before.cafe ? 'paid' : paidBy.includes(offer) ? 'copy' : refused.includes(offer) ? 'still' : 'short'
      if (result.bank === 'paid') paidBy.push(offer)
      if (result.bank === 'short') refused.push(offer)
      if (last.status === 200 && !receipts[paidBy.indexOf(offer)]) receipts[paidBy.indexOf(offer)] = last.receipt
      if (last.status === 200 && receipts[paidBy.indexOf(offer)] !== last.receipt) throw Error('A copy changed its receipt')
      result.receipt = paidBy.indexOf(offer) + 1
    }
    result.payments = paidBy.length
    result.refusals = refused.length
    result.saved = last.states
    result.offers = view(at)
    steps.push(result)
    if (result.cafe !== PRICE * paidBy.length) throw Error('The payments disagree with the ledger')
  }
  return { settings, steps, paidBy, path:'confirm/'+[settings.opening / 100, ...settings.steps].join(',') }
}

const times = n => ['','once','twice','three times'][n]
const offerOf = step => step.offers[step.offer - 1]

export function headline(step) {
  const { op, status, bank, payments } = step, state = step.offer && offerOf(step).state
  if (op === 'a') return ['The AI made an offer.','A second offer.','A third offer.'][step.offer - 1]
  if (op === 'm') return dollars(TOP_UP)+' arrives.'
  if (op === 'w') return TTL+' minutes pass.'
  if (op === 'y') {
    if (bank === 'paid' && payments > 1) return 'Jo paid '+times(payments)+'.'
    if (status === 502) return 'Jo said yes. No answer.'
    if (bank === 'paid') return 'Jo said yes. Paid once.'
    if (bank === 'copy') return 'Another yes. Just a copy.'
    if (bank === 'short') return 'Jo said yes. Refused.'
    if (bank === 'still') return 'Another yes. Still no.'
    return state === 'EXPIRED' ? 'Jo said yes. Too late.' : ['CONFIRMED','REFUSED'].includes(state) ? 'Another yes. Not sent.' : 'Yes after no. Not sent.'
  }
  if (status === 200) return 'Jo said no. Not paid.'
  if (state === 'SENT') return offerOf(step).paid ? 'Jo said no. Paid anyway.' : 'Jo said no. Didn’t count.'
  return state === 'CONFIRMED' ? 'Jo said no. Already paid.' : state === 'REFUSED' ? 'Jo said no. So did the bank.' : state === 'EXPIRED' ? 'Jo said no. It ran out.' : 'Jo said no again.'
}

const list = numbers => numbers.map(n => '#'+n).join(', ').replace(/, (?=[^,]*$)/, ' and ')

// An offer can also run out while Jo does something else.
export function explain(run, index) {
  const step = run.steps[index], gone = step.op === 'w' ? [] : step.offers.filter(o =>
    o.state === 'EXPIRED' && o.number !== step.offer && run.steps[index - 1].offers[o.number - 1].state !== 'EXPIRED').map(o => o.number)
  return describe(run, index)+(gone.length ? ' Offer '+list(gone)+' ran out.' : '')
}

function describe({ steps }, index) {
  const step = steps[index], { op, status, bank, answer, offer, payments, offers } = step
  const mine = offer && offerOf(step), price = dollars(PRICE), name = 'Offer #'+offer
  const sent = offers.filter(o => o.state === 'SENT')
  const open = sent.filter(o => !o.paid && !o.refused).map(o => o.number), shut = offers.filter(o => o.refused).map(o => o.number)
  if (op === 'a') {
    if (offer === 1) return 'Jo asked the assistant to pay the Cafe '+price+'. It can only offer. Jo says yes or no before it runs out at '+clock(mine.until)+'.'
    const earlier = offers.filter(o => o.number < offer && !o.refused && ['SENT','AWAITING_CONFIRMATION'].includes(o.state)).map(o => o.number)
    return 'The assistant makes a new offer. Each offer has its own retry key, so the bank would treat a yes to #'+offer+' as a new payment.'
      +(earlier.length ? ' Offer '+list(earlier)+(earlier.length > 1 ? ' are' : ' is')+' still open too.' : '')
  }
  if (op === 'm') return 'Checking has '+dollars(step.checking)+' now. Nothing pays by itself.'
    +(open.length ? ' But a yes to '+list(open)+' would.' : '')+(shut.length ? ' The bank already said no to '+list(shut)+', and that’s final.' : '')
  if (op === 'w') {
    const before = steps[index - 1], gone = offers.filter((o, i) => o.state === 'EXPIRED' && before.offers[i].state !== 'EXPIRED').map(o => o.number)
    return (gone.length ? 'Offer '+list(gone)+' ran out. ' : '')
      +(sent.length ? 'Offer '+list(sent.map(o => o.number))+(sent.length > 1 ? ' don’t' : ' doesn’t')+' run out. The '+TTL+' minutes stop counting at the first yes.' : gone.length ? 'Nothing was sent.' : 'Nothing changes.')
  }
  if (op === 'y') {
    const late = step.at >= mine.until && bank !== 'none' ? ' The '+TTL+' minutes were up at '+clock(mine.until)+', but they stop counting at the first yes.' : ''
    const unsure = 'The app can’t tell if money moved, so the offer stays Sent.'
    if (bank === 'paid') return (answer === 'x' ? 'The bank paid the Cafe '+price+', but its answer got lost. '+unsure : 'The bank paid the Cafe '+price+' and the app knows it.')
      +(payments > 1 ? ' '+name+' has its own retry key, so the bank saw a new payment.' : '')+late
    if (bank === 'copy') return (answer === 'x' ? 'The same offer sends the same key, so the bank returned a copy of receipt #'+step.receipt+'. That answer got lost too.'
      : 'The same offer sends the same key, so the bank returned a copy of receipt #'+step.receipt+'. Now the app knows it paid.')+late
    if (bank === 'short') return 'Checking has '+dollars(step.checking)+', so the bank refused. '
      +(answer === 'x' ? 'That answer got lost. '+unsure : 'That no is final. Even with more money, Jo needs a new offer.')+late
    if (bank === 'still') return 'The bank already refused this offer. The same offer sends the same key, so it gets the same no'
      +(step.checking >= PRICE ? ', even with '+dollars(step.checking)+' in Checking' : '')+'. '+(answer === 'x' ? 'That answer got lost too.' : 'Now the app knows nothing was paid.')+late
    if (bank === 'never') return 'The request never reached the bank, so nothing was paid'+(mine.paid ? ' this time' : '')+'. '+unsure+late
    return mine.state === 'EXPIRED' ? name+' ran out at '+clock(mine.until)+', so FinanceFlow sent nothing.'
      : mine.state === 'CONFIRMED' ? name+' already paid, so FinanceFlow sent nothing.'
      : mine.state === 'REFUSED' ? 'The bank already refused offer #'+offer+', so FinanceFlow sent nothing. Jo needs a new offer.' : 'Jo already said no to offer #'+offer+', so FinanceFlow sent nothing.'
  }
  if (status === 200) return 'Nothing had been sent, so the no counts. '+name+' is closed.'
  if (mine.state === 'SENT') return mine.paid
    ? 'Jo had already said yes. The bank paid the Cafe, but its answer got lost. The app won’t take the no, and it can’t say yet if money moved.'
    : 'Jo had already said yes, and that marked the offer Sent. The app won’t take a no after that, even though nothing has moved. '+(mine.refused ? 'Another yes would get the bank’s no.' : 'Another yes would try again.')
  return mine.state === 'CONFIRMED' ? name+' already paid. A no can’t undo it.'
    : mine.state === 'REFUSED' ? 'The bank already refused offer #'+offer+'. No money moved.'
    : mine.state === 'EXPIRED' ? name+' ran out at '+clock(mine.until)+'. No money moved.' : name+' is already closed.'
}

export function outcome(step) {
  const { op, status, bank, offer, receipt } = step
  if (op === 'a') return 'Offer #'+offer
  if (op === 'm') return '+'+dollars(TOP_UP)
  if (op === 'w') return step.offers.some(o => o.state === 'EXPIRED' && o.until > step.at - TTL) ? 'Ran out' : '–'
  if (status === 502) return 'No answer'
  if (status === 200) return op === 'n' ? 'Closed' : bank === 'copy' ? 'Copy of #'+receipt : 'Paid '+dollars(PRICE)
  if (bank === 'short') return 'Low funds'
  if (bank === 'still') return 'Still no'
  return { SENT:'Too late', CONFIRMED:'Already paid', EXPIRED:'Ran out', REJECTED:'Already closed', REFUSED:'Already refused' }[offerOf(step).state]
}
