// Shared Cached total examples: the browser runs them, and the PostgreSQL suite replays
// their transfers in transaction-service and their Dashboard reads in analytics-service.
import { cachedTotal, readCache } from '../src/cache.js'

export const cacheRuns = [
  '_6000,0.2.3.4.7,1', 'A6000,0.2.3.4.7,1', 'B6000,0.2.3.4.7,1', '_6000,0.2.6.8.9,1',
  '_6000,3.2.4.5.6,1', '_6000,0.2.3.4.7,0', '_6000,1.2.8.9.10,1', '_6000,0.1.6.7.12,1',
  '_30000,0.2.3.4.5,1', '_50001,0.2.3.4.12,1', 'A1,12.0.6.11.5,1', '_99999,0.2.3.4.7,0', 'B25000,4.1.2.3.10,1'
].map(code => cachedTotal(readCache(code)))
