// Writes the assistant-service test for the shared Second thoughts runs.
import source from '../engine/target/source.json' with { type: 'json' }
import { offersJunit } from '../src/offers-export.js'
import { offerRuns } from './offers-fixtures.mjs'

process.stdout.write(offersJunit(offerRuns, source.revision))
