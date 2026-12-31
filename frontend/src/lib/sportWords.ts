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

/** Refuses the word it stands on. */
const NOT = new Set('not no never without skip drop cancel scrap remove delete hate cannot cant dont wont inte ej icke aldrig ingen inget inga utan skippa slopa stryk bort ikke intet aldrig uden drop fjern'.split(' '))
/** "a run instead of a ride": the sport after these is the one left. */
const INSTEAD = new Set(['instead of', 'istället för', 'stället för', 'stedet for'])
/** What may stand between: "don't want to run", "vill inte ha någon löpning". */
const BETWEEN = new Set("a an the any to want wanna like have do be going go doing en ett et att ha göra någon något noget nogen at have vil vill skal ska".split(' '))
/** What may follow: "not a running class today". "Not a run for beginners" and "not running too fast" are runs. */
const AFTER = new Set(
  'class session workout classes today tonight now please thanks this time week at all anymore and or either pass passet klass idag ikväll nu tack alls den här gången och eller hold holdet i dag aften tak denne gang og'.split(' '),
)

const refusesAt = (said: string[], i: number) => NOT.has(said[i] ?? '') || (said[i] ?? '').endsWith("n't")

/** Whether the refusal is on the sport's word at `i` itself, not on something else in the clause. */
function isRefused(said: string[], i: number): boolean {
  let at = i - 1
  while (BETWEEN.has(said[at] ?? '')) at -= 1
  if (INSTEAD.has(`${said[at - 1] ?? ''} ${said[at] ?? ''}`)) return true
  // "never skip the run" wants it
  if (!refusesAt(said, at) || [at - 1, at - 2].some((n) => refusesAt(said, n))) return false
  return said.slice(i + 1).every((word) => AFTER.has(word))
}

/** What one runs on: "a run, no treadmill" is a run. */
const MACHINES = new Set(['treadmill', 'löpband', 'löpbandet', 'løbebånd', 'løbebåndet'])

export const isRun = (word: string): boolean => RUNNING_WORDS.has(word)

/**
 * Running when the clauses name running and no ride; Cycling otherwise. A word that is itself refused ("not a
 * run", "a run, not a ride") names nothing, nor does the same one before it ("a run. Not a run."). Any doubt
 * leaves it named: this one changes what is sent.
 */
export function namedSport(clauses: readonly string[][]): Sport {
  let named: string[] = []
  for (const said of clauses) {
    said.forEach((word, i) => {
      if (!isRun(word) && !CYCLING_WORDS.has(word)) return
      // "run" and "running", "löpning" and "löppass"
      if (!MACHINES.has(word) && isRefused(said, i)) named = named.filter((other) => MACHINES.has(other) || other.slice(0, 2) !== word.slice(0, 2))
      else named.push(word)
    })
  }
  return named.some(isRun) && !named.some((word) => CYCLING_WORDS.has(word)) ? 'running' : 'cycling'
}
