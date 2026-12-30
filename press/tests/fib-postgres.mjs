// Writes the assistant-service test for the shared Fib runs.
import source from '../engine/target/source.json' with { type: 'json' }
import { fibJunit } from '../src/fib-export.js'
import { fibRuns } from './fib-fixtures.mjs'

process.stdout.write(fibJunit(fibRuns, source.revision))
