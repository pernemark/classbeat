// Clauses that name nothing but speak of what was said just before them: "no thanks" takes it back, and
// "actually 2" or "a bit more" puts another number, unnamed, against it. Read so only when every word of
// the clause is in these lists. Pure.

import { kindOf } from './rideKnown'
import { numberAt } from './rideTokens'
import * as w from './rideWords'

const set = (words: string): ReadonlySet<string> => new Set(words.split(' '))

/** One of these must be there for a clause to take back the one before it. */
const TAKES_BACK = set(
  'no none nej nope nah not never nothing zero without inte ej icke ikke ingen inga inget ingenting intet utan uden forget scratch skip drop cancel undo remove delete away changed glöm strunta skippa slopa bort stryk ångrar glem fjern stryg fortryder droppa',
)
/** What may stand around it: "actually, none of them", "nej tack inte det". */
const AROUND = set(
  'actually or maybe perhaps on second thought thoughts take my oh ah well wait sorry please ok okay hmm hm oops really any of them those these that it this the just at all thanks thank you tack tak ' +
    'i we want do have mind i\'d faktiskt eller kanske ta mig egentligen förresten vänta alls dem dom det den de jag vi vill ha ju snälla ' +
    'faktisk egentlig alligevel vent slet overhovedet undskyld måske mig tag det jeg vil have over i',
)

const isNo = (token: string) => TAKES_BACK.has(token) || token.endsWith("n't")

/** "no", "no thanks", "actually none", "never mind": the clause before it is not meant. */
export const takesBack = (words: string[]): boolean => words.some(isNo) && words.every((token) => isNo(token) || AROUND.has(token))

/** What leads to another value: "actually 2", "make it 60", "or 4 instead". */
const LEADS = set(
  'actually oh well wait sorry hmm oops no nope make it do that of them those these let\'s say try change to i mean meant or rather instead maybe perhaps then so and only just about better ' +
    'faktiskt egentligen förresten vänta nej gör det ändra till jag menar menade eller snarare hellre istället stället kanske sen sedan så och bara ' +
    'faktisk egentlig alligevel vent undskyld gør lav ret til jeg mener mente snarere hellere stedet måske og kun ' +
    'please is enough tack räcker tak er nok av af dem',
)
/** Another amount, with no number. */
const AMOUNTS = set('more fewer less fler färre mer mindre flere færre mere')
const SMALL = set('a bit little few some lot lots much many lite lidt några nogle mycket många meget mange')
/** The longest list whose lines may be numbered. */
const LIST = 20
/** Of a class's length: "a bit shorter". */
const LENGTHS = set('shorter longer kortare längre kortere længere')

/** Whether every word only leads on ("actually", "no wait"), so that the clause after it goes with it. */
export const leadsOn = (words: string[]): boolean => words.every((token) => LEADS.has(token) || AROUND.has(token) || isNo(token))

export interface Unnamed {
  length: boolean
  counts: boolean
}

/**
 * Another number or amount with no name, and what it can be of: from 10 on a length, up to 20 a count.
 * `led`: the clause before it led on ("actually, 2"); a small number all alone is a list's ("2. Three climbs").
 */
export function unnamed(words: string[], led: boolean): Unnamed | null {
  const others = words.filter((token) => !LEADS.has(token) && !SMALL.has(token) && !(token === 'en' && token === words.at(-1)))
  if (words.some((token) => LENGTHS.has(token))) {
    // "no longer" and "3 longer climbs" are something else
    const about = words.some((token) => isNo(token) || kindOf(token) !== null || w.MUSIC_WORDS.has(token) || w.PART_OF_CLASS.has(token))
    return about ? null : { length: true, counts: false }
  }
  const amounts = others.filter((token) => AMOUNTS.has(token)).length
  // "bara en", da "gør det til to": numbers, where nothing follows them
  const end = words.at(-1) ?? ''
  const last = end === 'to' ? 2 : end === 'en' && words.length > 1 ? 1 : null
  const numbers = others.flatMap((token) => (AMOUNTS.has(token) ? [] : [numberAt([token], 0)]))
  if (numbers.includes(null)) return null
  if (last !== null) numbers.push(last)
  if (amounts > 0) return { length: true, counts: true }
  const all = numbers as number[]
  const alone = words.length === all.length && !led && all.every((n) => n <= LIST)
  if (all.length === 0 || alone) return null
  return { length: all.some((n) => n >= 10), counts: all.some((n) => n <= 20) }
}

/** Whether the word at `i` is refused or called off where it stands: "not a run", "a run, no". */
export const denied = (words: string[], i: number): boolean =>
  words.slice(Math.max(0, i - 4), i).some((token) => isNo(token) || w.NEGATORS.has(token)) || isNo(words[i + 1] ?? '')
