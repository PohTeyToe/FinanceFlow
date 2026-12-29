// Writes the PostgreSQL test for the shared Locks runs.
import source from '../engine/target/source.json' with { type: 'json' }
import { locksJunit } from '../src/locks-export.js'
import { lockRuns } from './locks-fixtures.mjs'

process.stdout.write(locksJunit(lockRuns, source.revision))
