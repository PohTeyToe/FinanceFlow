// Shared Signed out examples: the browser runs them, the PostgreSQL suite replays them on
// auth-service and the front end's own api.ts replays them against a local server.
import { EXAMPLES, readSession, trackSession } from '../src/session.js'

export const sessionRuns = [
  ...Object.values(EXAMPLES),
  'P1i,L2i,L3o,P4p,P5p,0', 'L5c,L6p,1', 'L4p,L8p,L12p,0', 'L3p,L4r,L8cx,L9i,0', 'P1i,P2o,L3p,L4p,0', 'L5o,P6i,P10o,0',
  'P2i,L5o,P6c,P7p,0', 'L5ox,L6p,L7i,P8i,L11c,L16r,0', 'P1i,L4c,P5c,P6i,1',
  'L5px,L6i,L7p,0', 'L5rx,L6p,L7r,L8i,0', 'L5px,L6p,L7i,L8p,0', 'P2i,L5p,L6i,P7r,P8i,0',
  'L5px,L6p,L7i,L8p,1', 'L5rx,L6p,L7r,L8i,1', 'L5cx,L6i,L7p,1', 'P2i,L5p,L6i,P7r,1', 'L5ox,L6i,P7i,L10o,1', 'L5r,L9c,L13p,1'
].map(code => trackSession(readSession(code)))
