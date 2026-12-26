// Shared Month end examples: the browser runs them and the PostgreSQL suite replays them in analytics-service.
import { CITIES, EXAMPLES, readMonths, trackMonths } from '../src/months.js'

export const monthRuns = [
  ...Object.values(EXAMPLES),
  // The last quarter hour of FinanceFlow's December in Toronto, then its first of January.
  'America.Toronto,u,x,27.29', 'America.Toronto,u,x,28.30', 'America.Toronto,u,A,27.29.32',
  'America.Toronto,h,_,27.29.32', 'America.Toronto,h,_,47.48.49', 'America.Toronto,h,x,32.52',
  'Asia.Tokyo,u,x,80.83', 'Asia.Tokyo,u,_,83.84.86', 'Asia.Tokyo,h,x,80.83', 'Asia.Tokyo,h,_,46.50.90',
  'Asia.Kolkata,h,_,69.70.71', 'Asia.Kathmandu,u,_,70.71.72', 'Asia.Kathmandu,h,x,70.72', 'Etc.GMT+12,h,_,0.1.2', 'Pacific.Kiritimati,h,_,103.104.143',
  // Browsers and Java can disagree about this one, so the test uses the browser's offset.
  'America.Edmonton,h,_,20.30.50',
  ...Object.keys(CITIES).flatMap((zone, i) => ['u','h'].map(server => zone.replaceAll('/', '.')+','+server+',_,'+[20 + i * 9, 40 + i * 9, 60 + i * 9].join('.')))
].map(code => trackMonths(readMonths(code)))
