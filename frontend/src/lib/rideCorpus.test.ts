import { describe, expect, it } from 'vitest'
import { readRide, type RideReading } from './rideRead'

// #1662: plain requests, typed the way instructors type them. Each line says what a person would say
// it states. The measure: at least 90 % of those fields are read, and none is read wrongly. Missing
// is the price of the doubt gate; `rideSketch.test.ts` holds what must never be read.

type Stated = Omit<RideReading, 'sport'>
type Corpus = [string, Stated][]

const EN: Corpus = [
  ['my class is 45 minutes', { length: 45 }],
  ['we want 45 min with 3 climbs', { length: 45, climbs: 3 }],
  ['I want a 45 minute class with three climbs', { length: 45, climbs: 3 }],
  ['we need 60 minutes for my Thursday group', { length: 60 }],
  ['can you make a 30 minute ride with sprints?', { length: 30, sprints: 'some' }],
  ['Hi! Can you make me a 45 min class with some good climbs please', { length: 45, climbs: 'some' }],
  ['hello, I need an hour for tonight, hard', { length: 60, effort: 'hard' }],
  ['i would like a 50 minute spin class with 4 climbs and a sprint finish', { length: 50, climbs: 4, finish: true }],
  ['my class is on monday evening, 45 min, moderate', { length: 45, effort: 'moderate' }],
  ['for my tuesday morning group, 30 minutes, easy', { length: 30, effort: 'easy' }],
  ['please give me a 40 minute class with intervals', { length: 40, intervals: 'some' }],
  ['45 minute class for beginners with two climbs', { length: 45, climbs: 2 }],
  ['we are a mixed level group, 60 min class, 5 climbs', { length: 60, climbs: 5 }],
  ['looking for a 45 minute endurance ride for saturday', { length: 45, steady: true }],
  ["I'd like 45 minutes with a lot of sprints", { length: 45, sprints: 'some' }],
  ['Friday lunch class, 30 min, lots of hills and 80s music', { length: 30, climbs: 'some', music: 'named' }],
  ['can we have a one hour ride with rock music', { length: 60, music: 'named' }],
  ['my sunday class is 75 minutes and I want it steady', { length: 75, steady: true }],
  ['need a class for 6pm, 45 min, 8 sprints', { length: 45, sprints: 8 }],
  ['good morning, we ride for 45 minutes today with three big climbs', { length: 45, climbs: 3 }],
  ['make it a tough one, 45 minutes', { length: 45, effort: 'hard' }],
  ['I want 6 climbs in my class this wednesday', { climbs: 6 }],
  ["it's for my advanced riders, 60 minute class, hard", { length: 60, effort: 'hard' }],
  ['thinking of a 45 minute pop music ride for my group', { length: 45, music: 'named' }],
  ['we would love a progressive 45 min class', { length: 45, build: true }],
  ['put together 50 minutes with climbs for thursday night thanks', { length: 50, climbs: 'some' }],
  ['45 min spin, 3 climbs, 6 sprints, no music', { length: 45, climbs: 3, sprints: 6, music: 'none' }],
  ['our class is an hour, four climbs, each harder than the last', { length: 60, climbs: 4, build: true }],
  ['I am teaching a 30 min express class at noon with sprints', { length: 30, sprints: 'some' }],
  ['hey could you do me 45 mins of intervals for the morning crew', { length: 45, intervals: 'some' }],
]

const SV: Corpus = [
  ['mitt pass är 45 minuter', { length: 45 }],
  ['vi vill ha 45 min med 3 backar', { length: 45, climbs: 3 }],
  ['jag vill ha ett 45 minuters pass med tre backar', { length: 45, climbs: 3 }],
  ['vi behöver 60 minuter till min torsdagsgrupp', { length: 60 }],
  ['kan du göra ett 30 minuters pass med spurter?', { length: 30, sprints: 'some' }],
  ['Hej! Kan du fixa ett pass på 45 minuter med några backar tack', { length: 45, climbs: 'some' }],
  ['hej, jag behöver en timme till ikväll, tufft', { length: 60, effort: 'hard' }],
  ['jag skulle vilja ha 50 minuter med 4 backar och en slutspurt', { length: 50, climbs: 4, finish: true }],
  ['mitt pass är på måndag kväll, 45 min, medel', { length: 45, effort: 'moderate' }],
  ['till min grupp på tisdag morgon, 30 minuter, lugnt', { length: 30, effort: 'easy' }],
  ['snälla ge mig ett 40 minuters pass med intervaller', { length: 40, intervals: 'some' }],
  ['45 minuters pass för nybörjare med två backar', { length: 45, climbs: 2 }],
  ['vi är en blandad grupp, 60 min pass, 5 backar', { length: 60, climbs: 5 }],
  ['söker ett 45 minuters distanspass till lördag', { length: 45, steady: true }],
  ['jag vill ha 45 minuter med många spurter', { length: 45, sprints: 'some' }],
  ['fredagens lunchpass, 30 min, mycket backar och 80 tals musik', { length: 30, climbs: 'some', music: 'named' }],
  ['kan vi få en timme med rockmusik', { length: 60, music: 'named' }],
  ['mitt söndagspass är 75 minuter', { length: 75 }],
  ['behöver ett pass till kl 18, 45 min, 8 spurter', { length: 45, sprints: 8 }],
  ['god morgon, vi kör 45 minuter idag med tre stora backar', { length: 45, climbs: 3 }],
  ['gör det tufft, 45 minuter', { length: 45, effort: 'hard' }],
  ['jag vill ha 6 backar i mitt pass på onsdag', { climbs: 6 }],
  ['det är för mina vana cyklister, 60 minuters pass, hårt', { length: 60, effort: 'hard' }],
  ['tänkte mig ett 45 minuters pass med popmusik för min grupp', { length: 45, music: 'named' }],
  ['vi vill gärna ha ett stegrande pass på 45 minuter', { length: 45, build: true }],
  ['fixa 50 minuter med backar till torsdag kväll tack', { length: 50, climbs: 'some' }],
  ['45 min spinning, 3 backar, 6 spurter, utan musik', { length: 45, climbs: 3, sprints: 6, music: 'none' }],
  ['vårt pass är en timme, fyra backar, varje backe hårdare', { length: 60, climbs: 4, build: true }],
  ['jag håller ett 30 minuters pass på lunchen med spurter', { length: 30, sprints: 'some' }],
  ['tjena kan ni göra 45 min intervaller för morgongänget', { length: 45, intervals: 'some' }],
]

const DA: Corpus = [
  ['mit hold er 45 minutter', { length: 45 }],
  ['vi vil have 45 min med 3 bakker', { length: 45, climbs: 3 }],
  ['jeg vil have et 45 minutters hold med tre bakker', { length: 45, climbs: 3 }],
  ['vi skal bruge 60 minutter til mit torsdagshold', { length: 60 }],
  ['kan du lave et 30 minutters hold med spurter?', { length: 30, sprints: 'some' }],
  ['Hej! Kan du lave et hold på 45 minutter med nogle bakker tak', { length: 45, climbs: 'some' }],
  ['hej, jeg har brug for en time til i aften, hårdt', { length: 60, effort: 'hard' }],
  ['jeg vil gerne have 50 minutter med 4 bakker og en slutspurt', { length: 50, climbs: 4, finish: true }],
  ['mit hold er på mandag aften, 45 min, moderat', { length: 45, effort: 'moderate' }],
  ['til mit hold tirsdag morgen, 30 minutter, roligt tempo', { length: 30, effort: 'easy' }],
  ['giv mig venligst et 40 minutters hold med intervaller', { length: 40, intervals: 'some' }],
  ['45 minutters hold for begyndere med to bakker', { length: 45, climbs: 2 }],
  ['vi er et blandet hold, 60 min, 5 bakker', { length: 60, climbs: 5 }],
  ['jeg søger et 45 minutters udholdenhed hold til lørdag', { length: 45, steady: true }],
  ['jeg vil have 45 minutter med mange spurter', { length: 45, sprints: 'some' }],
  ['fredagens frokosthold, 30 min, masser af bakker og 80er musik', { length: 30, climbs: 'some', music: 'named' }],
  ['kan vi få en time med rockmusik', { length: 60, music: 'named' }],
  ['mit søndagshold er 75 minutter', { length: 75 }],
  ['jeg skal bruge et hold til kl 18, 45 min, 8 spurter', { length: 45, sprints: 8 }],
  ['godmorgen, vi kører 45 minutter i dag med tre store bakker', { length: 45, climbs: 3 }],
  ['gør det hårdt, 45 minutter', { length: 45, effort: 'hard' }],
  ['jeg vil have 6 bakker på mit hold på onsdag', { climbs: 6 }],
  ['det er til mine øvede ryttere, 60 minutters hold, hårdt', { length: 60, effort: 'hard' }],
  ['jeg tænker et 45 minutters hold med popmusik til mit hold', { length: 45, music: 'named' }],
  ['vi vil gerne have et progressivt hold på 45 minutter', { length: 45, build: true }],
  ['lav 50 minutter med bakker til torsdag aften tak', { length: 50, climbs: 'some' }],
  ['45 min spinning, 3 bakker, 6 spurter, uden musik', { length: 45, climbs: 3, sprints: 6, music: 'none' }],
  ['vores hold er en time, fire bakker, hver bakke hårdere', { length: 60, climbs: 4, build: true }],
  ['jeg har et 30 minutters hold til frokost med spurter', { length: 30, sprints: 'some' }],
  ['hej kan i lave 45 min intervaller til morgenholdet', { length: 45, intervals: 'some' }],
]

/** The stated fields that were read, and every field read that was not stated so. */
function measure(corpus: Corpus) {
  let stated = 0
  let found = 0
  const missed: string[] = []
  const wrong: string[] = []
  for (const [text, expected] of corpus) {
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
  return { share: found / stated, stated, found, missed, wrong }
}

describe('plain requests', () => {
  it.each([
    ['en', EN],
    ['sv', SV],
    ['da', DA],
  ])('are read in %s: nine stated fields in ten, none wrongly', (language, corpus) => {
    expect(corpus.length).toBeGreaterThanOrEqual(25)
    const { share, stated, found, missed, wrong } = measure(corpus)
    console.info(`${language}: ${found}/${stated} stated fields read (${(share * 100).toFixed(1)} %), ${wrong.length} wrong`, missed)
    expect(wrong).toEqual([])
    expect(share, missed.join('\n')).toBeGreaterThanOrEqual(0.9)
  })
})
