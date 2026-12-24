// Words that carry no doubt and say nothing about the ride: how instructors ask, greet and say who
// and when the class is for. A clause is read only when every word of it is known, so plain
// requests need these. Data only, grouped by why a word is here.
//
// Before adding one: no sentence it can stand in may turn the reading round. So never a negation, a
// hedge, a comparison, "or", "each", "last", "next", "usually", a past tense ("had", "was",
// "skipped") or a verb of leaving out. Unknown words are never let through.

const words = (list: string): string[] => list.split(' ')

/** Hello and thank you. */
const POLITE = words('hi hello hey thanks thank great good hej hejsan tjena god godmorgen godmorgon tack tak')

/** "hi, I want", "can you make", "jag vill ha", "vi kör": may stand before the length. */
export const WISH: ReadonlySet<string> = new Set([
  ...POLITE,
  ...words('do ride kör kører morning morgon morgen'),
  ...words("i we you me us i'd we'd i'm we're i'll we'll want wants need needs would love like can could will please make give do have has put together looking thinking for"),
  ...words('jag vi du ni mig oss vill vilja ha skulle gärna kan behöver söker tänkte tänkt göra gör fixa ge få snälla'),
  ...words('jeg i vil gerne kan lave lav giv venligst søger tænker skal bruge brug har få'),
  ...words('a an the en ett et'),
])

/** The glue of a sentence: articles, prepositions, "is", "my". */
const GRAMMAR = words(
  "and with then for of af av to on at from that this it it's is are am be a an the my our their one many much lots lot bunch few dozen couple some only just " +
    'med och sedan så för på till som det den är blir mitt min mina vår vårt våra många mycket några lite par bara ' +
    'og til at er bliver mit mine vores vort mange masser nogle kun ' +
    'x × st stk - :',
)

/** The day and the time of the class being planned; never a past one. */
const DAYS_EN = words('monday tuesday wednesday thursday friday saturday sunday')
export const WHEN: ReadonlySet<string> = new Set([
  ...DAYS_EN,
  ...DAYS_EN.map((day) => `${day}'s`),
  ...words('today tonight tomorrow morning afternoon evening night noon lunch am pm'),
  ...words('måndag tisdag onsdag torsdag fredag lördag söndag idag ikväll imorgon morgon morse förmiddag eftermiddag kväll kvällen lunchen kl klockan'),
  ...words('mandag tirsdag torsdag lørdag søndag dag morgen formiddag aften aftenen frokost'),
])

/** "my Thursday group", "torsdagsgrupp", "frokosthold": the day or time and the class in one word. */
const compounds = (stems: string, ends: string) => words(stems).flatMap((stem) => words(ends).map((end) => stem + end))
const WHEN_CLASSES = [
  ...compounds('måndags tisdags onsdags torsdags fredags lördags söndags lunch morgon kvälls', 'pass passet grupp gruppen klass gäng gänget'),
  ...compounds('mandags tirsdags onsdags torsdags fredags lørdags søndags frokost morgen aften', 'hold holdet'),
  ...words("fredagens fredagspasset lunchtime"),
]

/** Who the class is for. A level of the group is not an effort of the class. */
const AUDIENCE = words(
  'group crew team people riders members beginners advanced intermediate experienced mixed level levels teach teaching ' +
    'grupp gruppen gänget deltagare cyklister nybörjare vana blandad nivå håller ' +
    'hold holdet ryttere deltagere begyndere øvede blandet niveau',
)

/** What a class is called, the sport, and what it is done to. */
const RIDE = words(
  'zone zon class session ride riding spin spinning indoor cycling cycle bike cykel cykling running run jog length längd længde ' +
    'gets get gör make kör köra kører køre we ride modstand motstånd resistance fun rolig låt tals er',
)

export const NEUTRAL: ReadonlySet<string> = new Set([...WISH, ...GRAMMAR, ...POLITE, ...WHEN, ...WHEN_CLASSES, ...AUDIENCE, ...RIDE])
