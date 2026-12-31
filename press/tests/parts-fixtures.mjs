// Shared Parts runs: every way to take the bank apart. The browser plays them and PostgreSQL replays them.
import { EXAMPLES, everyBuild, readParts, tapPay } from '../src/parts.js'

export const partRuns = [
  ...everyBuild(6000),
  ...[...Object.values(EXAMPLES), 'lt30000', 'lrt50000', 'rka30000', 'lrkt25001', 'rka25000', 'lkt1'].map(code => tapPay(readParts(code)))
].filter((run, i, all) => all.findIndex(other => other.path === run.path) === i)
