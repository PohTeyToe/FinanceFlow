// What the three checks look for and what they say. The page and the downloaded checker share this file,
// so a bank in the browser and an API on somebody's computer are judged the same way.
export const TAPS = 5
export const CHECKS = {
  again:{ name:'The same key again', money:'kten', receipts:'kde' },
  race:{ name:'Five at once', money:'kten', receipts:'kde' },
  edit:{ name:'A used key, another amount', money:'ktem', receipts:'kdem' }
}
// What was counted decides what can be said. Receipts alone never prove that money moved, or that it didn't.
// k is fine, t moved money twice, d gave one key two receipts. The rest gave a wrong answer: e is an error,
// n a new receipt number for the same payment, m a yes to an amount that wasn't paid.
export const SAYS = {
  money:{
    again:{ k:'Paid once. The second try got the first receipt.', t:'Paid twice.', e:'Paid once, but the second try got an error.', n:'The balance moved once, but the second try got a new receipt number.' },
    race:{ k:'Paid once, and the next try gets that receipt.', t:'Paid more than once.', e:'Paid once, but some got an error.', n:'The balance moved once, but there was more than one receipt number.' },
    edit:{ k:'Turned away. Only the first amount was paid.', t:'Paid more than the first amount.', e:'Only the first amount was paid, but the answer was an error.', m:'It said yes to the new amount and didn’t pay it.' }
  },
  receipts:{
    again:{ k:'The second try got the first receipt.', d:'The second try got a receipt of its own.', e:'The second try got an error.' },
    race:{ k:'They share one receipt, and the next try gets it too.', d:'More than one receipt for one key.', e:'Some got an error.' },
    edit:{ k:'Turned away.', d:'The new amount got a receipt of its own.', e:'The answer was an error, not a no.', m:'It said yes to the new amount, with the first receipt.' }
  }
}
const giveBack = 'Keep the receipt with the key and send that one back. If it saved more than one payment, the balance is wrong too, so lock the account while you pay.'
const once = { again:'Save the key with the payment, and look for it before you pay.',
  race:'Looking for the key isn’t enough, because they all look before one is saved. Lock the key first, or let the database refuse a second payment with it.',
  edit:'Tie each key to one payment, whatever the amount.' }
export const FIXES = {
  again:{ t:once.again, d:once.again, e:'Look for the key before you pay, and send back the receipt you find.', n:giveBack },
  race:{ t:once.race, d:once.race, e:'Let the others wait for the first one and send back its receipt. “Still working on it” (409) is fine too.', n:giveBack },
  edit:{ t:once.edit, d:once.edit, e:'Say what’s wrong. FinanceFlow answers 409.', m:'Compare the request with the one that used the key. FinanceFlow answers 409 when they differ.' }
}

// What one answer shows. Unclear is everything that may not come from the code that pays, or doesn't say what it
// did: a yes without a receipt, a redirect, a sign-in that ran out, a rate limit. Nothing unclear ever passes.
export function read({ status, receipt }) {
  if (status >= 200 && status < 300) return receipt === null ? 'unclear' : 'receipt'
  // 503 is also how many servers say that you ask too often.
  if (status === 0 || status >= 500 && status !== 503) return 'broke'
  if (status === 409 || status === 425) return 'busy'
  return status >= 400 && ![401, 403, 407, 408, 429, 503].includes(status) ? 'no' : 'unclear'
}

function round(check, replies) {
  const kinds = replies.map(read), last = kinds.at(-1), early = kinds.slice(0, -1)
  if (new Set(replies.filter((_, i) => kinds[i] === 'receipt').map(reply => reply.receipt)).size > 1) return 'd'
  if (kinds.includes('unclear') || !kinds.includes('receipt')) return 'b'
  if (check === 'race') {
    if (last !== 'receipt' || early.some(kind => kind === 'broke' || kind === 'no')) return 'e'
    // If none of them got through together, the later one says nothing about that.
    return early.includes('receipt') ? 'k' : 'b'
  }
  if (early[0] !== 'receipt') return 'b'
  if (check === 'again') return last === 'receipt' ? 'k' : 'e'
  return last === 'receipt' ? 'm' : last === 'broke' ? 'e' : replies.at(-1).status === 425 ? 'b' : 'k'
}

// What one key got: its replies in the order they were sent, each an HTTP status (0 for no answer) and a receipt or null.
// `moved` is how many payments left the account meanwhile, or null if nobody could count them. b means this can't tell.
export function judge(check, replies, moved = null) {
  const letter = round(check, replies)
  if (moved === null) return letter
  if (moved !== 1) return moved > 1 ? 't' : 'b'
  return letter !== 'd' ? letter : check === 'edit' ? 'm' : 'n'
}
// One bad round is enough, and no other round hides it. After that, one unclear round means nothing else is sure.
export const worst = letters => ['t','d','b','n','e','m','k'].find(letter => letters.includes(letter)) ?? 'b'

export const isResult = (counted, text) => (counted === 'money' || counted === 'receipts') && text.length === 3
  && Object.values(CHECKS).every((check, i) => check[counted].includes(text[i]))
