import { describe, expect, it } from 'vitest'
import { readRide, type RideReading } from './rideRead'

// #1662: the held-out sentences, written before the rule that weighs unknown words by the strength
// of the evidence, and committed before it. No word list is tuned to them: a wrong read here is
// mended by a rule, never by its word; a miss may stay. The corpus in `rideCorpus.test.ts` is
// frozen beside it and grew with the word lists, so only this file says how unseen text reads.

type Stated = Omit<RideReading, 'sport'>
type Table = [string, Stated][]

const PLAIN_EN: Table = [
  ['could you sort out a 40 minute session with five climbs', { length: 40, climbs: 5 }],
  ['my slot at the leisure centre is 50 minutes', { length: 50 }],
  ['members love a sweat so give us 6 sprints', { sprints: 6 }],
  ["planning tomorrow's lesson, 45 minutes, hard", { length: 45, effort: 'hard' }],
  ['one hour charity ride with plenty of hills', { length: 60, climbs: 'some' }],
  ['just 30 minutes because people have to get back to work', { length: 30 }],
  ['warm welcome for newcomers, 45 min, easy', { length: 45, effort: 'easy' }],
  ['design something lasting 55 minutes around 3 big hills', { length: 55, climbs: 3 }],
  ['we meet for 45 minutes every thursday', { length: 45 }],
  ['dear coach, ten sprints and a playlist full of disco', { sprints: 10, music: 'named' }],
  ['birthday class for Anna, 60 min, lots of rock', { length: 60, music: 'named' }],
  ['i teach seniors, 40 minutes, gentle', { length: 40, effort: 'easy' }],
  ['four climbs please, the crew adores them', { climbs: 4 }],
  ['set up 8 x 30 second sprints for the club', { sprints: 8 }],
  ['the gym booked me for 90 minutes on sunday', { length: 90 }],
  ['intervals would be perfect for my squad', { intervals: 'some' }],
  ['a 25 minute taster for new joiners', { length: 25 }],
  ['end it with a sprint finish, 45 minutes total', { length: 45, finish: true }],
  ['open with an easy spin, then five climbs', { climbs: 5 }],
  ['halloween theme, 45 minutes, spooky music', { length: 45, music: 'named' }],
]

const PLAIN_SV: Table = [
  ['fixa ihop 40 minuter med fem backar åt oss', { length: 40, climbs: 5 }],
  ['min tid på friskvårdscentret är 50 minuter', { length: 50 }],
  ['medlemmarna älskar svett så ge oss 6 spurter', { sprints: 6 }],
  ['planerar morgondagens lektion, 45 minuter, tufft', { length: 45, effort: 'hard' }],
  ['en timmes välgörenhetspass med gott om backar', { length: 60, climbs: 'some' }],
  ['bara 30 minuter eftersom folk ska tillbaka till jobbet', { length: 30 }],
  ['ett varmt välkomnande för nykomlingar, 45 min, lugnt', { length: 45, effort: 'easy' }],
  ['bygg något som varar 55 minuter kring 3 stora backar', { length: 55, climbs: 3 }],
  ['vi ses 45 minuter varje torsdag', { length: 45 }],
  ['kära coach, tio spurter och en spellista full av disco', { sprints: 10, music: 'named' }],
  ['födelsedagspass för Anna, 60 min, massor av rock', { length: 60, music: 'named' }],
  ['jag leder seniorer, 40 minuter, lugnt', { length: 40, effort: 'easy' }],
  ['fyra backar tack, gänget avgudar dem', { climbs: 4 }],
  ['lägg upp 8 x 30 sekunder spurter åt klubben', { sprints: 8 }],
  ['gymmet har bokat mig 90 minuter på söndag', { length: 90 }],
  ['intervaller vore perfekt för mitt lag', { intervals: 'some' }],
  ['ett provpass på 25 minuter för nya medlemmar', { length: 25 }],
  ['avsluta med en spurt på slutet, totalt 45 minuter', { length: 45, finish: true }],
  ['inled med lätt trampning, sedan fem backar', { climbs: 5 }],
  ['halloweentema, 45 minuter, läskig musik', { length: 45, music: 'named' }],
]

const PLAIN_DA: Table = [
  ['strik 40 minutter sammen med fem bakker til os', { length: 40, climbs: 5 }],
  ['min tid i idrætscentret er 50 minutter', { length: 50 }],
  ['medlemmerne elsker sved så giv os 6 spurter', { sprints: 6 }],
  ['planlægger morgendagens lektion, 45 minutter, hårdt', { length: 45, effort: 'hard' }],
  ['en times velgørenhedshold med rigeligt med bakker', { length: 60, climbs: 'some' }],
  ['kun 30 minutter fordi folk skal tilbage på arbejde', { length: 30 }],
  ['en varm velkomst til nye, 45 min, let tur', { length: 45, effort: 'easy' }],
  ['byg noget der varer 55 minutter omkring 3 store bakker', { length: 55, climbs: 3 }],
  ['vi mødes 45 minutter hver torsdag', { length: 45 }],
  ['kære træner, ti spurter og en playliste fuld af disco', { sprints: 10, music: 'named' }],
  ['fødselsdagshold for Anna, 60 min, masser af rock', { length: 60, music: 'named' }],
  ['jeg underviser seniorer, 40 minutter, roligt', { length: 40, effort: 'easy' }],
  ['fire bakker tak, flokken forguder dem', { climbs: 4 }],
  ['sæt 8 x 30 sekunders spurter op til klubben', { sprints: 8 }],
  ['centret har booket mig 90 minutter på søndag', { length: 90 }],
  ['intervaller ville være perfekt til mit hold', { intervals: 'some' }],
  ['et prøvehold på 25 minutter for nye medlemmer', { length: 25 }],
  ['slut af med en spurt til sidst, 45 minutter i alt', { length: 45, finish: true }],
  ['start med let trampen, derefter fem bakker', { climbs: 5 }],
  ['halloweentema, 45 minutter, uhyggelig musik', { length: 45, music: 'named' }],
]

// Nothing is firmly asked for in these: any field read from them is wrong.
const DOUBT_EN: string[] = [
  "I wouldn't bother with sprints",
  'knock the 3 climbs off the plan',
  'the 45 minute slot got cancelled',
  'my old instructor always did 60 minutes',
  'could we get away with just shy of an hour',
  'scrap those five hills',
  'people moaned about the eight sprints',
  'anything longer than 30 minutes loses them',
  'i am unsure whether 45 minutes works',
  'the other studio runs 50 minute classes',
  'three climbs was far too many',
  'hold the music',
  'sprints make me want to cry',
  'if there is time we might add 2 climbs',
  'swap the climbs for something flat',
  'we are bored of 45 minute rides',
  'steer clear of anything intense',
  'two fewer sprints than we did',
  'i cannot face another 60 minutes',
  'sick of hills honestly',
]

const DOUBT_SV: string[] = [
  'jag skulle inte bry mig om spurter',
  'stryk de 3 backarna från planen',
  '45-minuterspasset blev inställt',
  'min gamla instruktör körde alltid 60 minuter',
  'kan vi komma undan med strax under en timme',
  'skrota de där fem backarna',
  'folk klagade på de åtta spurterna',
  'allt längre än 30 minuter tappar dem',
  'jag är osäker på om 45 minuter funkar',
  'den andra studion har pass på 50 minuter',
  'tre backar var alldeles för många',
  'spar på musiken',
  'spurter får mig att vilja gråta',
  'om det finns tid lägger vi kanske till 2 backar',
  'byt ut backarna mot något platt',
  'vi är trötta på 45-minuterspass',
  'håll dig borta från allt intensivt',
  'två spurter färre än vi gjorde',
  'jag orkar inte 60 minuter till',
  'trött på backar faktiskt',
]

const DOUBT_DA: string[] = [
  'jeg ville ikke bøvle med spurter',
  'stryg de 3 bakker fra planen',
  '45-minutters holdet blev aflyst',
  'min gamle instruktør kørte altid 60 minutter',
  'kan vi slippe afsted med lige knap en time',
  'skrot de der fem bakker',
  'folk brokkede sig over de otte spurter',
  'alt længere end 30 minutter taber dem',
  'jeg er usikker på om 45 minutter virker',
  'det andet studie har hold på 50 minutter',
  'tre bakker var alt for mange',
  'spar på musikken',
  'spurter giver mig lyst til at græde',
  'hvis der er tid tilføjer vi måske 2 bakker',
  'byt bakkerne ud med noget fladt',
  'vi er trætte af 45-minutters hold',
  'hold dig fra alt intensivt',
  'to spurter færre end vi lavede',
  'jeg orker ikke 60 minutter mere',
  'træt af bakker ærlig talt',
]

/** The stated fields that were read, and every field read that was not stated so. */
function measure(table: Table) {
  let stated = 0
  let found = 0
  const missed: string[] = []
  const wrong: string[] = []
  for (const [text, expected] of table) {
    const got: Partial<RideReading> = readRide(text)
    delete got.sport
    const want = new Map<string, unknown>(Object.entries(expected))
    stated += want.size
    for (const [field, value] of Object.entries(got)) {
      if (want.get(field) === value) found += 1
      else wrong.push(`${text}: ${field}=${String(value)}`)
    }
    for (const field of want.keys()) if (!(field in got)) missed.push(`${text}: ${field}`)
  }
  return { share: stated === 0 ? 1 : found / stated, stated, found, missed, wrong }
}

// The share of stated fields read when the rule was first run, rounded down. Not a target to tune to.
const REACHED = { en: 0.7, sv: 0.7, da: 0.66 }

describe('held-out sentences', () => {
  it.each([
    ['en', PLAIN_EN, DOUBT_EN],
    ['sv', PLAIN_SV, DOUBT_SV],
    ['da', PLAIN_DA, DOUBT_DA],
  ] as const)('are never read wrongly in %s', (language, plain, doubtful) => {
    expect(plain.length).toBeGreaterThanOrEqual(20)
    expect(doubtful.length).toBeGreaterThanOrEqual(20)
    const { share, stated, found, missed, wrong } = measure([...plain, ...doubtful.map((text): [string, Stated] => [text, {}])])
    console.info(`${language}: ${found}/${stated} stated fields read (${(share * 100).toFixed(1)} %), ${wrong.length} wrong`, { missed, wrong })
    expect(wrong).toEqual([])
    expect(share).toBeGreaterThanOrEqual(REACHED[language])
  })
})
