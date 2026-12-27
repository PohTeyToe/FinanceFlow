// Shared Power cut runs: the browser plays them and the PostgreSQL suite crashes a server on the same lines.
import { EXAMPLES, powerCuts, readPower } from '../src/power.js'

export const powerRuns = [
  ...Object.values(EXAMPLES),
  // Every line, saved together and one by one.
  'tA6000', 'tA6000,01', 'tA6000,234', 't_6000,235', 'eA6000,01', 'eA6000,2', 'eA6000,3', 'eA6000,5',
  'e_6000,2', 'e_6000,3', 'e_6000,45',
  // Cuts during a copy or a refusal, three saved payments, and amounts at the edges.
  'tA6000,611', 't_6000,666', 't_20000,661', 'tA1,56', 'tA50000,6', 'e_30000,4', 'e_30000,25', 'e_12345,444'
].map(code => powerCuts(readPower(code)))
