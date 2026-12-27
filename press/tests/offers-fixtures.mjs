// Shared Second thoughts runs: the browser plays them and the PostgreSQL suite replays them
// through assistant-service and transaction-service.
import { EXAMPLES, readOffers, trackOffers } from '../src/offers.js'

export const offerRuns = [
  ...Object.values(EXAMPLES),
  '500,n1,y1,n1', '500,w,y1,n1', '500,y1d,n1,w,y1,n1', '500,y1x,w,y1x,y1,y1', '500,y1,a,n2,y2',
  '40,y1x,y1d,m,y1x,n1,y1,y1', '40,y1,n1,a,m,y2,y1,n2', '500,a,a,y3x,y2,n1,w,y3', '40,y1d,w,m,y1,y1'
].map(code => trackOffers(readOffers(code)))
