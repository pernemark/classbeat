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

/**
 * What is taken back: what the nearest clause names, every part, two things, or everything; with 'sport' also a
 * sport that the nearest clause names alone. That one changes what is sent, so only a refusal of it by itself counts,
 * and a "no" only when no other wish follows ("a run, no, 45 minutes").
 */
export type Back = 'nearest' | 'parts' | 'both' | 'everything' | 'sport' | 'sport, if last'

const POINTS: readonly (readonly [Back, ReadonlySet<string>])[] = [
  ['nearest', set('it that den det')],
  ['parts', set('them em those these all any none dem dom dessa alla några samtliga allihop allihopa alle disse nogen nogle')],
  ['both', set('both either neither båda bägge begge')],
  ['everything', set('everything allt alltihop alltihopa alltsammans rubbet alt alting')],
]
/** Two words that point: "the lot", "det hele", "de där", da "de her" ("de" alone is an article too). */
const POINTS_IN_TWO: Record<string, Back> = {
  ...{ 'the lot': 'everything', 'whole lot': 'everything', 'whole thing': 'everything', 'det hele': 'everything' },
  ...{ 'de där': 'parts', 'de här': 'parts', 'de der': 'parts', 'de her': 'parts' },
}
/** Those that stand for a thing by themselves; "all" and "that" may belong to the word after them. */
const PRONOUNS = set('it them em those these that both dem dom det den dessa disse båda begge')
/** "take them out", "they are out"; "all out" and "work it out" refuse nothing. */
const OUT_WITH = set('take takes taking leave leaving throw chuck kick get rule are is want count')

/** Whether the word at `i` refuses, in a clause that points at something. */
function refuses(words: string[], i: number): boolean {
  const token = words[i] ?? ''
  // "can't wait", "kan inte vänta"
  if (['wait', 'vänta', 'vente'].includes(words[i + 1] ?? '')) return false
  if (isNo(token)) return true
  if (token === 'out') return words[i - 1] !== 'all' && words.slice(0, i).some((other) => OUT_WITH.has(other))
  // da "vi springer dem over"; sv "springer" is to run
  if (token.startsWith('spring')) return words.includes('over')
  // sv "låt bli dem", da "lad dem være", "lad være med det"
  if (token === 'bli') return ['låt', 'låter'].includes(words[i - 1] ?? '')
  return (token === 'være' || token === 'ude') && ['lad', 'lader'].some((lad) => words.includes(lad)) && (i === words.length - 1 || ['lad', 'lader'].includes(words[i - 1] ?? ''))
}

/** What may follow a refusal and refuse nothing more: "we'll skip today". */
const AFTER = set('today tonight now then time week idag ikväll nu då dag aften uge gången denna denne')
const isFiller = (token: string) => AROUND.has(token) || AFTER.has(token) || token === 'över'
/** At the end of a clause these are as often something else: "non stop", "ease off", "keep it low". */
const NOT_LAST = set(
  'off away low lower limit change swap swapping stop cut cutting spare minus lose ban reduce halve leave leaves tired sick fed struggle bored moan complain ' +
    'spring spara spar sparar byt byta byter minska trött trötta træt trætte sluta skift skifter',
)

/** "we'll go without", "I'd rather not", "vi hoppar över": nothing stands after the refusal, so it is of what stands before. */
function endsInRefusal(words: string[], refusals: number[]): boolean {
  const last = refusals.at(-1)!
  const token = words[last] ?? ''
  // "why not!"
  return !NOT_LAST.has(token) && !['why', 'varför', 'hvorfor'].includes(words[last - 1] ?? '') && words.slice(last + 1).every(isFiller)
}

const MAKES = set('make be let get become feel vara bli göra være blive gøre gör gør')

/** "don't make it boring", "det ska inte vara tråkigt", "gör det inte tråkigt": the mood of the class, no field. */
function isMood(words: string[], refusals: number[]): boolean {
  return refusals.some((i) => {
    if (!MAKES.has(words[i + 1] ?? '') && !(MAKES.has(words[i - 2] ?? '') && PRONOUNS.has(words[i - 1] ?? ''))) return false
    const rest = words.slice(i + 1).filter((token) => !MAKES.has(token))
    const several = rest.some((token) => POINTS.some(([back, points]) => back !== 'nearest' && points.has(token)))
    return !several && rest.some((token) => !isFiller(token) && numberAt([token], 0) === null)
  })
}

/**
 * What the clause takes back of what stands before it, or null. `named`: whether a word names a field: a clause
 * with one refuses that ("without any climbs"), unless the refusal stands right by a pronoun ("skip them and
 * do 6 sprints").
 */
export function takesBack(words: string[], named: (words: string[]) => boolean): Set<Back> | null {
  const refusals = words.flatMap((_, i) => (refuses(words, i) ? [i] : []))
  if (refusals.length === 0 || isMood(words, refusals)) return null
  const isNamed = named(words)
  if (isNamed) {
    const beside = refusals.some((i) => [i - 1, i + 1].some((n) => PRONOUNS.has(words[n] ?? '') && !named([words[n + 1] ?? '', words[n + 2] ?? ''])))
    if (!beside) return null
  }
  const out = new Set(POINTS.flatMap(([back, points]) => (words.some((token) => points.has(token)) ? [back] : [])))
  words.forEach((token, i) => {
    const back = POINTS_IN_TWO[`${token} ${words[i + 1] ?? ''}`]
    if (back !== undefined) out.add(back)
  })
  const ends = !isNamed && endsInRefusal(words, refusals)
  if (ends && out.size === 0) out.add(words[0] === 'de' || words[0] === 'they' ? 'parts' : 'nearest')
  // "no", "no thanks", "never mind"
  const bare = words.every((token) => isNo(token) || AROUND.has(token)) // with a refusal, as found above
  if (bare && out.size === 0) out.add('nearest')
  // "skip it", "vi springer det over"; not "can't wait for it", "not that far", "never skip it"
  const [only] = refusals
  const beside = refusals.length === 1 && only !== undefined && PRONOUNS.has(words[only + 1] ?? '') && words.slice(only + 2).every((token) => token === 'over' || token === 'please')
  if (out.has('nearest') && beside) out.add('sport')
  else if (out.has('nearest') && (bare || (ends && refusals.length === 1))) out.add('sport, if last')
  return out.size > 0 ? out : null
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
