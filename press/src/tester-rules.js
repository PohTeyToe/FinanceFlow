// What the three checks look for and what they say. The page and the downloaded checker share this file,
// so a bank in the browser and an API on somebody's computer are judged the same way.
export const TAPS = 5
export const CHECKS = {
  again:{ name:'The same key again', letters:'kten' },
  race:{ name:'Five at once', letters:'kten' },
  edit:{ name:'A used key, another amount', letters:'ktem' }
}
// k is fine, t moved money twice. The rest moved the right money and gave the wrong answer: e is an error,
// n a new receipt number, m a yes to an amount that was never paid.
export const SAYS = {
  again:{ k:'Paid once. The second try got the first receipt.', t:'Paid twice.', e:'Paid once, but the second try got an error.', n:'Paid once, but the second try got a new receipt number.' },
  race:{ k:'Paid once, and the next try gets that receipt.', t:'Paid more than once.', e:'Paid once, but some got an error.', n:'Paid once, but with more than one receipt number.' },
  edit:{ k:'Turned away. Only the first amount was paid.', t:'Paid both amounts.', e:'Only the first amount was paid, but the answer was an error.', m:'It said yes to the new amount and didn’t pay it.' }
}
const giveBack = 'Keep the receipt with the key and send that one back.'
export const FIXES = {
  again:{ t:'Save the key with the payment, and look for it before you pay.', e:'Look for the key before you pay, and send back the receipt you find.', n:giveBack },
  race:{ t:'Looking for the key isn’t enough, because they all look before one is saved. Lock the key first, or let the database refuse a second payment with it.',
    e:'Let the others wait for the first one and send back its receipt. “Still working on it” (409) is fine too.', n:giveBack },
  edit:{ t:'Tie each key to one payment, whatever the amount.', e:'Say what’s wrong. FinanceFlow answers 409.', m:'Compare the request with the one that used the key. FinanceFlow answers 409 when they differ.' }
}

// `replies` are in the order they were sent, each with its HTTP status (0 for no answer) and its receipt, or null.
// `moved` is how many payments left the account, or null if nobody looked. b means these replies can't tell, for
// example because a sign-in ran out or a rate limit answered before the payment code did.
const TURNED_AWAY = [401, 403, 429]
export function judge(check, replies, moved = null) {
  const [first] = replies, last = replies.at(-1)
  const receipts = new Set(replies.filter(reply => reply.receipt !== null).map(reply => reply.receipt))
  const paid = moved ?? receipts.size, broke = reply => reply.status === 0 || reply.status >= 500
  if (paid > 1) return 't'
  if (!paid || !receipts.size || replies.some(reply => TURNED_AWAY.includes(reply.status)) || (check !== 'race' && first.receipt === null)) return 'b'
  if (check === 'edit') return last.receipt !== null ? 'm' : broke(last) ? 'e' : 'k'
  if (last.receipt === null || replies.some(broke)) return 'e'
  return receipts.size > 1 ? 'n' : 'k'
}

export const isResult = text => typeof text === 'string' && text.length === 3
  && Object.values(CHECKS).every(({ letters }, i) => letters.includes(text[i]))
