// Writes the gateway test for the shared Timed out examples.
import source from '../engine/target/source.json' with { type: 'json' }
import { gatewayJunit } from '../src/gateway-export.js'
import { gatewayRuns } from './gateway-fixtures.mjs'

process.stdout.write(gatewayJunit(gatewayRuns, source.revision))
