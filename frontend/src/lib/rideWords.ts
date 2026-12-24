// The words `rideRead` knows, in en, sv and da. Data only. All three languages are tried on every
// text, since people mix them, so a word that means something else in another one is left out
// (sv "rolig" is fun, sv "låt" is let, "let" is also English).

const set = (words: string): ReadonlySet<string> => new Set(words.split(' '))

export type Effort = 'easy' | 'moderate' | 'hard'
export type PartKind = 'climbs' | 'sprints' | 'intervals'

/** The words that name a part, singular and plural. */
export const PART_WORDS: Record<PartKind, ReadonlySet<string>> = {
  climbs: set(
    'climb climbs climbing hill hills hilly backe backar backen backarna backig backigt bakke bakker bakken bakkerne bakket stigning stigningar stigninger klättring klättringar klatring klatringer',
  ),
  sprints: set('sprint sprints sprintar sprinter sprinten spurt spurts spurter spurten spurterna spurterne'),
  intervals: set('interval intervals intervall intervaller intervallen intervallerna intervallerne'),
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
/** da "to" (two) is also English "to": it is a number only before these. */
export const DANISH_TWO_BEFORE = set('bakker stigninger klatringer spurter intervaller timer')

export const HOUR_UNITS = set('hour hours hr hrs h timme timmes timmar time times timer timers')
export const MINUTE_UNITS = set('min mins minute minutes minuter minuters minuterna minutter minutters minutterne')
export const SECOND_UNITS = set('s sec secs second seconds sek sekunder sekunders')

export const HALF = set('half halv halvt')
export const QUARTER = set('quarter quarters kvart kvarts')
export const AND = set('and och og')

/** The class itself: "a 45 minute ride", "ett pass på 45 minuter". */
export const CLASS_WORDS = set(
  'class session ride workout run lesson spin spinning pass passet klass klassen hold holdet tur turen träning træning cykelpass spinningpass spinningklass cykelhold cykeltur löppass löprunda løbetur løbehold',
)
/** "make it 45 minutes": the words before the class's length. */
export const MAKE = set('make gör göra lav gør')
export const IT = set('it det den')
/** One part: "a 15 minute climb" is its length, not the class's. */
export const SINGULAR_PARTS = set('climb hill backe bakke stigning klättring klatring sprint spurt interval intervall')
/** "45m" is minutes, "100m repeats" is metres. */
export const REPEATS = set('repeats repeat reps rep')

/** A length next to one of these is a part of the class, not the class. */
export const PART_OF_CLASS = set(
  'warm warmup cool cooldown uppvärmning uppvärmningen opvarmning opvarmningen nedvarvning nedvarvningen nedkøling nedjogging rest vila pause paus',
)
/** "the last 10 minutes", "every 10 min". */
export const SLICE = set('last first final sista första sidste første every each varje hver hvert')
/** "climbs of 15 minutes": with a part word before it, a part's length. */
export const OF = set('of på a à')

export const NEGATORS = set('no not without zero inga ingen inget inte utan uden ikke skip nada')
/** What may stand between a negator and what it denies ("no more big climbs", "inte några spurter"). */
export const NEGATION_FILLERS = set(
  'any more real big long hard short heavy extra the a or nor eller ha have har want vill med några någon nogen nogle fler flere music songs',
)
/** "not too many sprints" names sprints; it does not deny them. */
export const HEDGES = set('too many much för for många mange lika så')

/** Words a count never reaches across ("45 min with sprints"). */
export const COUNT_STOPS = set('with med and och og of the then sedan så after efter before före før i in on at last sista sidste zone zon till til half halv kvart quarter')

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
export const EACH = set('each every varje hver hvert')

export const MUSIC_WORDS = set(
  'music song songs playlist playlists spotify tracks soundtrack musik musiken musikken spellista spellistan låtar låtarna playliste spilleliste sange sangene rock pop techno edm disco metal schlager hiphop house',
)
/** What "no" before them means: no music at all. A denied genre ("no metal") does not. */
export const MUSIC_ITSELF = set('music song songs musik musiken musikken låtar sange')
