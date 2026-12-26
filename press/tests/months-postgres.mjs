// Writes the analytics-service test for the shared Month end examples.
import source from '../engine/target/source.json' with { type: 'json' }
import { monthsJunit } from '../src/months-export.js'
import { monthRuns } from './months-fixtures.mjs'

process.stdout.write(monthsJunit(monthRuns, source.revision))
