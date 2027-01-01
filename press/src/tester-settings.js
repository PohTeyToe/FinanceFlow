// The settings file of the downloaded checker. The page's form and the checker read it with the same rules.
export const SAMPLE = {
  url:'http://localhost:8080/api/transactions/transfer',
  headers:{ Authorization:'Bearer ${TOKEN}' },
  key:'Idempotency-Key',
  body:{ fromAccountId:'yours', toAccountId:'another', amount:1 },
  amount:'amount',
  receipt:'id'
}
const FIELDS = ['url','method','headers','key','body','amount','receipt','balance','settle','timeout']
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isName = value => typeof value === 'string' && /^[\w!#$%&'*+.^`|~-]{1,100}$/.test(value)

// A long account number has to arrive digit by digit, and a plain number keeps only about 15.
export const readJson = text => JSON.parse(text, (_, value, context) => {
  if (typeof value !== 'number' || (context?.source ?? String(value)).replace(/\D/g, '').length <= 15) return value
  if (!context?.source || !JSON.rawJSON) throw Error('This browser would round the long number in there. Use a newer one.')
  return JSON.rawJSON(context.source)
})
const copyOf = value => value === null || typeof value !== 'object' || JSON.isRawJSON?.(value) ? value
  : Array.isArray(value) ? value.map(copyOf) : Object.fromEntries(Object.entries(value).map(([name, part]) => [name, copyOf(part)]))

// "data.0.id" finds the id of the first item in data.
export const pick = (value, path) => path.split('.').reduce((at, name) => at !== null && typeof at === 'object' && Object.hasOwn(at, name) ? at[name] : undefined, value)
export function place(value, path, to) {
  const copy = copyOf(value), names = path.split('.'), last = names.pop()
  let at = copy
  for (const name of names) {
    if (!Object.hasOwn(at, name)) at[name] = {}
    at = at[name]
    if (at === null || typeof at !== 'object') throw Error('There’s no room for '+path+' in the body.')
  }
  Object.defineProperty(at, last, { value:to, enumerable:true, writable:true, configurable:true })
  return copy
}

// Twice the amount, written the way the API writes it: 1 is 2, and "1.00" is "2.00".
export const another = amount => typeof amount === 'string' ? (Number(amount) * 2).toFixed(amount.split('.')[1]?.length ?? 0) : amount * 2

function address(text, what) {
  let url
  try { url = new URL(text) } catch { throw Error(what+' needs a full address, such as '+SAMPLE.url+'.') }
  if (!/^https?:$/.test(url.protocol)) throw Error(what+' has to start with http:// or https://.')
  if (url.username || url.password) throw Error('Leave the password out of '+what.toLowerCase()+'. Put it in a header.')
  return url.href
}
// This computer. Everything else might be somebody's real bank.
export const isHere = url => /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/.test(new URL(url).hostname)

export function readSettings(raw) {
  if (!plain(raw)) throw Error('The settings are one JSON object.')
  const unknown = Object.keys(raw).find(name => !FIELDS.includes(name))
  if (unknown) throw Error('There’s no setting called '+unknown.slice(0, 40)+'.')
  const { method = 'POST', headers = {}, key = 'Idempotency-Key', body, amount = 'amount', receipt = 'id', balance, settle = 3, timeout = 30 } = raw
  const url = address(raw.url, 'The payment')
  if (!['POST','PUT','PATCH'].includes(method)) throw Error('The method is POST, PUT or PATCH.')
  if (!plain(headers) || Object.entries(headers).some(([name, value]) => !isName(name) || typeof value !== 'string')) throw Error('Each header needs a name and a text.')
  for (const [name, value] of Object.entries(headers)) {
    if (/^(accept-encoding|connection|content-length|expect|keep-alive|te|trailer|transfer-encoding|upgrade)$/i.test(name)) throw Error('Leave out the header '+name+'. The checker needs to set that one itself.')
    if (/[^\x20-\x7e]/.test(value)) throw Error('The header '+name+' has a character that can’t go in a header, maybe a curly quote.')
  }
  if (!plain(body)) throw Error('The body is the JSON object your API expects.')
  for (const [name, path] of Object.entries({ amount, receipt })) if (typeof path !== 'string' || !path) throw Error('Say where the '+name+' is, such as '+SAMPLE[name]+'.')
  const value = pick(body, amount)
  if (!(typeof value === 'number' || typeof value === 'string' && /^\d{1,9}(\.\d{1,6})?$/.test(value)) || !(value > 0 && value <= 1e9)) throw Error('The body needs a number above 0 at '+amount+'.')
  if (typeof key !== 'string' || (key.startsWith('body.') ? key.length < 6 : !isName(key))) throw Error('The key goes in a header, such as Idempotency-Key, or in the body, such as body.requestId.')
  if (key.startsWith('body.')) place(body, key.slice(5), '')
  if (balance !== undefined && (!plain(balance) || typeof balance.at !== 'string' || !balance.at)) throw Error('The balance needs a url, and at, where the number is in its answer.')
  if (typeof timeout !== 'number' || !(timeout >= 1 && timeout <= 120)) throw Error('The timeout is 1 to 120 seconds.')
  if (typeof settle !== 'number' || !(settle >= 0.2 && settle <= 60)) throw Error('Settle is 0.2 to 60 seconds.')
  return { url, method, headers, key, body, amount, receipt, settle, timeout, ...(balance && { balance:{ url:address(balance.url, 'The balance'), at:balance.at } }) }
}
