// Writes the analytics-service test for the shared Cached total examples.
import source from '../engine/target/source.json' with { type: 'json' }
import cache from '../engine/target/cache.json' with { type: 'json' }
import { cacheJunit } from '../src/export.js'
import { cacheRuns } from './cache-fixtures.mjs'

process.stdout.write(cacheJunit(cacheRuns, source.revision, cache.ttlMinutes))
