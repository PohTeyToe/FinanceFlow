// The things on the shelf under the machine. Each one opens an experiment and stands beside it there.
// `ask` is the question the experiment answers. It's the link's full name for a screen reader.
export const shelf = {
  power:    { id:'power-cut', name:'Power', ask:'What if it goes out halfway?', to:'power' },
  again:    { id:'press-again', name:'Again', ask:'Which buttons can I press twice?', to:'again' },
  locks:    { id:'crossed-locks', name:'Locks', ask:'Can two payments get stuck?', to:'locks' },
  tester:   { id:'the-tester', name:'Tester', ask:'Does my own payment API pay twice?', to:'tester' },
  parts:    { id:'loose-parts', name:'Parts', ask:'How many must break before I pay twice?', to:'parts' },
  gateway:  { id:'timed-out', name:'Timeout', ask:'Does “unavailable” mean I didn’t pay?', to:'gateway' },
  fib:      { id:'the-fib', name:'Fib', ask:'Can the AI get a lie past the bank?', to:'fib' },
  month:    { id:'month-end', name:'Midnight', ask:'Which month did I pay in?', to:'month' },
  spending: { id:'track-spending', name:'Shopping', ask:'What counts as spending?', to:'spending' },
  retry:    { id:'edit-retry', name:'Edit', ask:'Change one thing in a retry', to:'retry' }
}
// Reached from another experiment, so they have a picture but no place on the shelf.
const elsewhere = { compare:'Cash', receipts:'Receipt', wallets:'Wallets', confirm:'Offer', session:'Login', closed:'Closed account', pages:'Statement', cache:'Dashboard' }
export const nameOf = view => shelf[view]?.name ?? elsewhere[view]
export const picture = view => `<img src="./things/${view}.webp" alt="" width="160" height="160" draggable="false">`
