// The words that name a run or a ride, in en, sv and da (#1544). Pure.

export type Sport = 'cycling' | 'running'

// Whole words only, compared case aside. "runners" and "spinal" are other words, so "for
// runners who also ride" names no run, and a word inside a longer one never counts.
const RUNNING_WORDS: ReadonlySet<string> = new Set([
  // en
  'run',
  'runs',
  'running',
  'jog',
  'jogs',
  'jogging',
  'treadmill',
  // sv
  'löpning',
  'löppass',
  'löpa',
  'springa',
  'jogga',
  'joggning',
  'löprunda',
  'löprundor',
  'löpträning',
  'löpband',
  'löpbandet',
  'springpass',
  'intervallöpning',
  // da
  'løb',
  'løbe',
  'løbetur',
  'løbehold',
  'jogge',
  'løbetræning',
  'løbebånd',
  'løbebåndet',
  'intervalløb',
])

const CYCLING_WORDS: ReadonlySet<string> = new Set([
  // en
  'ride',
  'rides',
  'riding',
  'cycle',
  'cycling',
  'spin',
  'spinning',
  'bike',
  'biking',
  // sv
  'cykel',
  'cykla',
  'cykling',
  'cykelpass',
  'spinningpass',
  // da
  'cykle',
  'cykelhold',
  'cykeltur',
])

/** The text's words, lower case: runs of letters and digits in any script, so "løb," is "løb". An "ö" typed as two characters is one. */
export function words(text: string): string[] {
  return text.normalize('NFC').toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '')
}

/** Running when the text names running and no ride; Cycling otherwise. */
export function namedSport(text: string): Sport {
  const said = words(text)
  const runs = said.some((word) => RUNNING_WORDS.has(word))
  const rides = said.some((word) => CYCLING_WORDS.has(word))
  return runs && !rides ? 'running' : 'cycling'
}

