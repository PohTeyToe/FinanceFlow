// Every bank the page can build, by the parts that are out.
import { testBank } from '../src/tester.js'

export const outs = ['l','r','c','k'].reduce((sets, part) => [...sets, ...sets.map(set => set+part)], [''])
export const everyBank = outs.map(testBank)
