// Shared Again runs: each button with two and with four taps, with a look first and without. The browser plays them
// and PostgreSQL replays them. Payments are the machine's own, so its shared examples already replay those.
import { EXAMPLES, MAX_TAPS, pressAgain, readAgain } from '../src/again.js'

export const againRuns = [...Object.entries(EXAMPLES).filter(([act]) => act !== 'p').map(([, code]) => code), 'o0', 'o99999']
  .flatMap(code => [2, MAX_TAPS].flatMap(taps => ['', 'l'].filter(look => !(look && code === 'm')).map(look => pressAgain(readAgain(code+','+taps+look)))))
