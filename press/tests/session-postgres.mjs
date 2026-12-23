// Writes the auth-service test for the shared Signed out examples.
import source from '../engine/target/source.json' with { type: 'json' }
import { sessionJunit } from '../src/session-export.js'
import { sessionRuns } from './session-fixtures.mjs'

process.stdout.write(sessionJunit(sessionRuns, source.revision))
