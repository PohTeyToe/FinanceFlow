// Writes the crash test for the shared Power cut runs.
import source from '../engine/target/source.json' with { type: 'json' }
import { powerJunit } from '../src/power-export.js'
import { powerRuns } from './power-fixtures.mjs'

process.stdout.write(powerJunit(powerRuns, source.revision))
