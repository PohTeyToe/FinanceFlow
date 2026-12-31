// Writes the PostgreSQL test for the shared Parts runs.
import source from '../engine/target/source.json' with { type: 'json' }
import { partsJunit } from '../src/parts-export.js'
import { partRuns } from './parts-fixtures.mjs'

process.stdout.write(partsJunit(partRuns, source.revision))
