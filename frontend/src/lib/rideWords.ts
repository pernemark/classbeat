// The words `rideRead` knows, in en, sv and da. Data only. All three languages are tried on every
// text, since people mix them, so a word that means something else in another one is left out of
// the effort and music words (sv "rolig" is fun, sv "låt" is let, "let" is also English).
//
// The reader reads only what is plain: a clause with a word that is in none of these lists is in
// doubt and nothing in it is read. So a word belongs here only if no sentence it can stand in turns
// the reading round: never a negation, a hedge, a comparison, "or", "each", "last" or another time.

const set = (words: string): ReadonlySet<string> => new Set(words.split(' '))

export type Effort = 'easy' | 'moderate' | 'hard'
export type PartKind = 'climbs' | 'sprints' | 'intervals'

/** The words that name a part, singular and plural. */
export const PART_WORDS: Record<PartKind, ReadonlySet<string>> = {
  climbs: set(
    'climb climbs climbing hill hills hilly backe backar backen backarna backig backigt bakke bakker bakken bakkerne bakket stigning stigningar stigninger klättring klättringar klättringen klättringarna klatring klatringer klatringen klatringerne stigningen stigningarna stigningerne',
  ),
  sprints: set('sprint sprints sprintar sprinter sprinten sprintarna sprinterna sprinterne sprintene spurt spurts spurter spurten spurterna spurterne'),
  intervals: set('interval intervals intervall intervaller intervallen intervallerna intervallet intervallerne'),
}

/** The starts of compound words that name a part ("backpass", "intervallpass", "bakketræning"). */
export const PART_PREFIXES: Record<PartKind, readonly string[]> = {
  climbs: ['backpass', 'backintervall', 'backträning', 'backrepetition', 'bakkepas', 'bakkeinterval', 'bakketræning', 'hillrep', 'klätterpass', 'klatrepas'],
  sprints: ['sprintpass', 'sprintpas', 'sprintintervall', 'sprintinterval', 'sprintträning', 'spurtpas', 'spurtpass'],
  intervals: ['intervallpass', 'intervalpas', 'intervallträning', 'intervaltræning', 'intervalhold', 'intervallklass'],
}

/** One word for "a sprint at the end". */
export const FINISH_WORDS = set('slutspurt slutspurten spurtavslutning spurtafslutning sprintfinish')
/** "sprint finish", "spurt på slutet": what stands after the sprint word. */
export const END_WORDS = set('finish finishen avslutning afslutning slutet slutningen end sidst slut')

export const NUMBER_WORDS: ReadonlyMap<string, number> = (() => {
  const out = new Map<string, number>()
  const add = (words: string, first: number, step = 1) =>
    words.split(' ').forEach((word, i) => out.set(word, first + i * step))
  add('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen', 1)
  add('ett två tre fyra fem sex sju åtta nio tio elva tolv tretton fjorton femton sexton sjutton arton nitton', 1)
  add('et to tre fire fem seks syv otte ni ti elleve tolv tretten fjorten femten seksten sytten atten nitten', 1)
  add('twenty thirty forty fifty sixty seventy eighty ninety', 20, 10)
  add('tjugo trettio fyrtio femtio sextio sjuttio åttio nittio', 20, 10)
  add('tyve tredive fyrre halvtreds tres halvfjerds firs halvfems', 20, 10)
  // Compounds: sv "fyrtiofem", da "femogfyrre".
  const sv = 'ett två tre fyra fem sex sju åtta nio'.split(' ')
  const da = 'en to tre fire fem seks syv otte ni'.split(' ')
  for (const tens of ['tjugo', 'trettio', 'fyrtio', 'femtio', 'sextio']) sv.forEach((unit, i) => out.set(tens + unit, (out.get(tens) ?? 0) + i + 1))
  for (const tens of ['tyve', 'tredive', 'fyrre', 'halvtreds']) da.forEach((unit, i) => out.set(`${unit}og${tens}`, (out.get(tens) ?? 0) + i + 1))
  return out
})()

/** "a", "an", "en": one, but only where one part or one hour can be meant. */
export const ARTICLES = set('a an en ett et')
/** da "fire" (four) is also English "fire": it is no number after these. */
export const ENGLISH_BEFORE = set('on the with of and pure')
/** da "to" (two) is also English "to": it is a number only before these. */
export const DANISH_TWO_BEFORE = set('bakker stigninger klatringer spurter intervaller timer')

/** "forty five", "fyrtio fem": the tens and the units one number is written in, of one language each. */
export const TENS_AND_UNITS: readonly (readonly [tens: ReadonlySet<string>, units: ReadonlySet<string>])[] = [
  [set('twenty thirty forty fifty sixty seventy eighty ninety'), set('one two three four five six seven eight nine')],
  [set('tjugo trettio fyrtio femtio sextio sjuttio åttio nittio'), set('ett två tre fyra fem sex sju åtta nio')],
]
/** What stands between the two ends of a range, with the hyphen. */
export const RANGE_LINKS = set('- to till til')

export const HOUR_UNITS = set('hour hours hr hrs h timme timmes timmar time times timer timers')
export const MINUTE_UNITS = set('min mins minute minutes minuter minuters minuterna minutter minutters minutterne')
export const SECOND_UNITS = set('s sec secs second seconds sek sekunder sekunders')

export const HALF = set('half halv halvt')
export const QUARTER = set('quarter quarters kvart kvarts kvarter kvarters')
export const AND = set('and och og')

/** The class itself: "a 45 minute ride", "ett pass på 45 minuter". */
export const CLASS_WORDS = set(
  'class session ride workout run lesson spin spinning pass passet klass klassen hold holdet tur turen träning træning cykelpass spinningpass spinningklass cykelhold cykeltur löppass löprunda løbetur løbehold',
)
/** More than one class: a number before a part and one of these counts classes ("two hill classes"). */
export const CLASS_PLURALS = set('classes sessions rides workouts runs lessons klasser lektioner ture turer')
/** After a part, these start something new: "one climb in my class" has a climb, "one climb class" does not say. */
export const NEW_PHRASE = set('a an en ett et the my our in i on på with med for för to till til at of av af then sedan så')
/** "make it 45 minutes": the words before the class's length. */
export const MAKE = set('make gör göra lav gør')
export const IT = set('it det den')
/** One part: "a 15 minute climb" is its length, not the class's. */
export const SINGULAR_PARTS = set('climb hill backe bakke stigning klättring klatring sprint spurt interval intervall')
/** "45m" is minutes, "100m repeats" is metres. */
export const REPEATS = set('repeats repeat reps rep')

/** "half the 6 sprints": a share of a number is not the number. */
export const SHARES = set('half halv halva hälften halvdelen third thirds quarter quarters fourth tredjedel tredjedelar fjärdedel tredjedele fjerdedel')
export const SHARE_OF = set('the of as my our those these them that av af så de den mina mine')

/** A length next to one of these is a part of the class, not the class. */
export const PART_OF_CLASS = set(
  'warm warmup cool cooldown uppvärmning uppvärmningen opvarmning opvarmningen nedvarvning nedvarvningen nedkøling nedjogging rest vila pause paus',
)
/** Repetitions: beside one, a number is not the class's count and a length not the class's. */
export const BLOCKS = set('block blocks set sets round rounds main omgång omgångar runde runder varv')
/** "climbs of 15 minutes": with a part word before it, a part's length. */
export const OF = set('of på a à')

/** Between a counted group and what is in it: "3 sets of 4 sprints", "3 sæt med 4 spurter". */
export const GROUP_LINKS = set('of with med af av på a à')
/** Those of them that English does not have: before one, "to" is Danish two ("to sæt med"). */
export const DANISH_LINKS = set('med af på à x :')
/** "a couple of sets", "et par sæt", "both sets". */
export const SEVERAL = set('couple few several dozen both par några flera båda nogle begge')
/** "4 sprints in 3 rounds", "4 spurter i 3 omgange". */
export const WITHIN = set('in across i på')
export const PER = set('per pr')
/** What follows a number that has no noun of its own: "and 3 in the second half", "and one at the end". */
export const PLACE = set('in at on i på to till til')
/** "a quarter of the class": a share, not a time. */
export const OF_WHOLE = set('of av af')

/** The closed list of plain refusals, read only directly on the word they refuse. */
export const NEGATORS = set('no without zero inga ingen inget utan uden')
/** What may stand between them ("without any music", "inga några"). */
export const ANY = set('any några nogen nogle')
/** "no climbs or sprints": the refusal carries on. After "and" it may not, so that one is unread. */
export const OR = set('or nor eller')
/** What may follow a refusal's word; anything else ("no sprint finish") leaves it in doubt. */
export const AFTER_REFUSAL = set('and och og or nor eller with med please thanks tack tak')

/** What may stand between a count and its part ("three big climbs"). */
export const ADJECTIVES = set(
  'big long short hard heavy real steep good seated standing tough all out stora långa korta tunga branta tuffa hårda store lange korte tunge stejle hårde',
)
export const EFFORT_WORDS: Record<Effort, ReadonlySet<string>> = {
  easy: set('easy easier gentle recovery chill relaxed lätt lätta lugn lugnt lugna återhämtning restitution rolige afslappet'),
  moderate: set('moderate medium medel måttlig måttligt moderat middel mellanhård mellemhård'),
  hard: set('hard tough intense brutal killer hård hårt hårda hårde hårdt tuff tufft tuffa intensiv intensivt jobbig jobbigt benhård benhårt krævende'),
}
/** Danish "let" (easy) is English "let": only before these. */
export const DANISH_EASY_BEFORE = set('hold pas tur træning løbetur cykeltur')
/** An effort word beside these describes a part or the music, not the class. */
export const NOT_THE_CLASS = set('warm warmup cool cooldown down uppvärmning opvarmning nedvarvning nedkøling start starts finish finishes end börja börjar avsluta slut slutet starte slutte rock house techno style')

export const STEADY_WORDS = set(
  'steady endurance uthållighet uthållighetspass udholdenhed udholdenhedstræning distans distanspass distancetræning aerobic aerob z2',
)

export const BUILD_WORDS = set('progressive progressively progression progressiv progressivt progressiva builds stegrande stegring stegringar stigande stigende opbyggende uppbyggande')
export const HARDER = set('harder tougher hårdare tuffare hårdere tungere tyngre')
/** "a bit easier": which way, not how easy. ("Easier" by itself is read as easy.) */
export const SOFTER = set('lighter gentler lättare lugnare mildare lettere blidere roligere')
export const EACH = set('each every varje hver hvert')
/** "each one harder", "varje gång hårdare". */
export const EACH_OF = set('one time gång gang')
/** "each harder than the last": the only comparisons that are understood. */
export const THAN_BEFORE = ['than the last', 'than the one before', 'than the previous', 'than the last one']

export const MUSIC_WORDS = set(
  'music song songs playlist playlists spotify tracks soundtrack musik musiken musikken spellista spellistan låtar låtarna playliste spilleliste sange sangene rock pop techno edm disco metal schlager hiphop house rockmusik popmusik technomusik discomusik',
)
/** What "no" before them means: no music at all. A denied genre ("no metal") does not. */
export const MUSIC_ITSELF = set('music song songs musik musiken musikken låtar sange')
