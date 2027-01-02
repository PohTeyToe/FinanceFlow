// Writes the PostgreSQL test for the shared Again runs of one service, account or auth.
import source from '../engine/target/source.json' with { type: 'json' }
import { againJunit, serviceOf } from '../src/again-export.js'
import { againRuns } from './again-fixtures.mjs'

process.stdout.write(againJunit(againRuns.filter(run => serviceOf(run) === process.argv[2]), source.revision))
