// Clauses that speak of what was said before them without naming it. A refusal with a word that points back
// ("we'll skip them", "vi kör utan det") takes it back, whatever else the clause says; so does one of nothing
// but such words ("no thanks"). "Actually 2" or "a bit more" puts another number, unnamed, against it. Pure.

import { REFUSALS } from './rideDoubt'
import { kindOf } from './rideKnown'
import { numberAt } from './rideTokens'
import * as w from './rideWords'

const set = (words: string): ReadonlySet<string> => new Set(words.split(' '))

/** Refuses where nothing but the words around it stands with it. */
const TAKES_BACK = set('no without zero drop away changed never ingen inga inget utan uden slet')
/** What may stand around it: "actually, none of them", "nej tack inte det". */
const AROUND = set(
  'actually or maybe perhaps on second thought thoughts take my oh ah well wait sorry please ok okay hmm hm oops really any of them those these that it this the just at all thanks thank you tack tak ' +
    'i we want do have mind i\'d faktiskt eller kanske ta mig egentligen förresten vänta alls dem dom det den de jag vi vill ha ju snälla ' +
    'faktisk egentlig alligevel vent slet overhovedet undskyld måske mig tag det jeg vil have over i',
)

const isNo = (token: string) => TAKES_BACK.has(token) || REFUSALS.has(token) || token.endsWith("n't")

/** What is taken back: what the nearest clause names, every part, two things, or everything. */
export type Back = 'nearest' | 'parts' | 'both' | 'everything'

const POINTS: readonly (readonly [Back, ReadonlySet<string>])[] = [
  ['nearest', set('it that den det')],
  ['parts', set('them em those these all any none dem dom dessa alla några samtliga alle disse nogen nogle')],
  ['both', set('both either neither båda bägge begge')],
  ['everything', set('everything allt alltihop alltihopa alltsammans rubbet alt alting')],
]
/** "de där", "de her", da "dem": "de" alone is a subject, or an article. */
const POINTS_AFTER_DE = set('där här der her')
/** Those that stand for a thing by themselves; "all" and "that" may belong to the word after them. */
const PRONOUNS = set('it them em those these that both dem dom det den dessa disse båda begge')
/** "take them out", "they are out"; "all out" and "work it out" refuse nothing. */
const OUT_WITH = set('take takes taking leave leaving throw chuck kick get rule are is want count')

/** Whether the word at `i` refuses, in a clause that points at something. */
function refuses(words: string[], i: number): boolean {
  const token = words[i] ?? ''
  if (isNo(token)) return true
  if (token === 'out') return words[i - 1] !== 'all' && words.slice(0, i).some((other) => OUT_WITH.has(other))
  // da "vi springer dem over"; sv "springer" is to run
  if (token.startsWith('spring')) return words.includes('over')
  // sv "låt bli dem", da "lad dem være", "lad være med det"
  if (token === 'bli') return ['låt', 'låter'].includes(words[i - 1] ?? '')
  return (token === 'være' || token === 'ude') && ['lad', 'lader'].some((lad) => words.includes(lad)) && (i === words.length - 1 || ['lad', 'lader'].includes(words[i - 1] ?? ''))
}

/**
 * What the clause takes back of what stands before it, or null. `named`: whether a word names a field: a clause
 * with one refuses that ("without any climbs"), unless the refusal stands right by a pronoun ("skip them and
 * do 6 sprints").
 */
export function takesBack(words: string[], named: (words: string[]) => boolean): Set<Back> | null {
  const refusals = words.flatMap((_, i) => (refuses(words, i) ? [i] : []))
  if (refusals.length === 0) return null
  if (named(words)) {
    const beside = refusals.some((i) => [i - 1, i + 1].some((n) => PRONOUNS.has(words[n] ?? '') && !named([words[n + 1] ?? '', words[n + 2] ?? ''])))
    if (!beside) return null
  }
  const out = new Set(POINTS.flatMap(([back, set]) => (words.some((token) => set.has(token)) ? [back] : [])))
  if (words.some((token, i) => token === 'de' && POINTS_AFTER_DE.has(words[i + 1] ?? ''))) out.add('parts')
  // "the whole thing", "det hele"
  if (words.some((token, i) => (token === 'whole' && ['thing', 'lot'].includes(words[i + 1] ?? '')) || (token === 'hele' && words[i - 1] === 'det'))) out.add('everything')
  if (out.size > 0) return out
  // "no", "no thanks", "never mind"
  return words.every((token) => isNo(token) || AROUND.has(token)) ? new Set(['nearest']) : null
}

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
