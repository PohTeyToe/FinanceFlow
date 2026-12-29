// Shared Locks runs: every order the steps can go in, each way of locking. The browser plays them and
// PostgreSQL replays them with two connections.
import { crossing, everyOrder, readLocks } from '../src/locks.js'

const play = code => crossing(readLocks(code))
export const lockRuns = [
  ...['t', 'o', 'n'].flatMap(order => everyOrder({ order, jo:6000, sam:4000 })),
  // Someone pays again after the database cancelled them, before or after the other one is done.
  ...['o6000.4000,jsjsbjsss', 'o6000.4000,jsjsbsjss', 'o6000.4000,sjsjbsjjj', 'o6000.4000,sjjsbjsss'].map(play),
  // Halfway, and amounts at the edges.
  ...['t1.50000,sjsjsj', 't50000.50000,jjs', 'n1.50000,jsjssj', 'n50000.50000,jjsssj', 'o12345.1,jsj'].map(play)
].filter((run, i, all) => all.findIndex(other => other.path === run.path) === i)
