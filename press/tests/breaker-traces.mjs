// What the browser's circuit breaker did in 300 timelines and 700 random call sequences.
// PressBreakerTest.java runs the same calls through the gateway's own Resilience4j.
import limits from '../engine/target/gateway.json' with { type: 'json' }
import { anyRun, anyTrace, dice, gatewayRuns } from './gateway-fixtures.mjs'

const roll = dice(75)
const traces = [...gatewayRuns, ...Array.from({ length:300 }, () => anyRun(roll))].map(run => run.trace)
  .concat(Array.from({ length:700 }, () => anyTrace(roll)))
process.stdout.write(JSON.stringify({ limits, traces }))
