import { describe, expect, it } from 'vitest'
import { readRide, type RideReading } from './rideRead'
import { sketchRide } from './rideSketch'
import { MAX_CHARS } from './rideTokens'

// #1662 AC1: what the words say in en, sv and da, what is assumed, and the rough profile.

type Read = Omit<RideReading, 'sport'>

/** Everything read but the sport, which `sportHint` owns. */
function read(text: string): Read {
  const out: Partial<RideReading> = readRide(text)
  delete out.sport
  return out
}

describe('what the words say', () => {
  it.each<[string, Read]>([
    // en
    ['45 minutes, three climbs', { length: 45, climbs: 3 }],
    ['30 minute intervals with eight sprints', { length: 30, intervals: 'some', sprints: 8 }],
    ['A hard 60 min class with hills and no music', { length: 60, effort: 'hard', climbs: 'some', music: 'none' }],
    ['an easy recovery ride for an hour', { length: 60, effort: 'easy' }],
    ['half an hour of steady endurance', { length: 30, steady: true }],
    ['1.5 hours, zone 2', { length: 90, steady: true }],
    ['an hour and a half with a playlist', { length: 90, music: 'named' }],
    ['1 hour 15 min, forty-five sprints', { length: 75, sprints: 20 }],
    ['45-50 min, 5-7 sprints', { length: 45, sprints: 5 }],
    ['45 to 50 minutes', { length: 45 }],
    ['20 min sprints', { length: 20, sprints: 'some' }],
    ['40 min, no sprints', { length: 40, sprints: 0 }],
    ['no climbs or sprints please', { climbs: 0, sprints: 0 }],
    ['no sprints, three big climbs', { sprints: 0, climbs: 3 }],
    ['45 min with 8 x 30 sec sprints', { length: 45, sprints: 8 }],
    ['three 5 min climbs, 50 minutes', { length: 50, climbs: 3 }],
    ['45 min, 10 min warm up, 4 climbs of 5 minutes', { length: 45, climbs: 4 }],
    ['6 x 3 min intervals', { intervals: 6 }],
    ['climbs with a sprint finish', { climbs: 'some', finish: true }],
    ['four climbs, each harder than the last', { climbs: 4, build: true }],
    ['a progressive ride that gets harder and harder', { build: true }],
    ['ninety minutes of rock music', { length: 90, music: 'named' }],
    ['45 min, easy warm-up, hard climbs', { length: 45, climbs: 'some' }],
    ['not too hard, not too many sprints', { sprints: 'some' }],
    ['a climb and a hill session', { climbs: 1 }],
    ['build me a class', {}],
    ['I want to sprint', { sprints: 'some' }],
    ['3 sets of 4 sprints', { sprints: 'some' }],
    ['every 10 min a sprint, 40 min', { length: 40, sprints: 'some' }],
    ['45 minuter utan backar och spurter', { length: 45, climbs: 0, sprints: 0 }],
    ['I have 2 hours, make it 45 minutes', { length: 45 }],
    ['a 45 minute ride, 1 hour at most', { length: 45 }],
    ['45 min, 20 min hard', {}],
    ['two lengths: 30 min or 60 min', {}],
    ['45 min with a 15 min climb', { length: 45, climbs: 'some' }],
    ['three 15 minute climbs', { climbs: 3 }],
    ['a 5 minute warm-up and three 4 minute climbs, 30 seconds hard', { climbs: 3 }],
    ['a 45 min interval class', { length: 45, intervals: 'some' }],
    ['sprints: 8', { sprints: 8 }],
    ['sprints x 8', { sprints: 8 }],
    ['8 x sprints', { sprints: 8 }],
    ['8x30s sprints', { sprints: 8 }],
    ['sprints: 30 sec', { sprints: 'some' }],
    ['45m', { length: 45 }],
    ["45'", { length: 45 }],
    ['45 min.', { length: 45 }],
    ['1h30m', { length: 90 }],
    ['100m repeats, 50m sprints', { sprints: 'some' }],
    ['90', {}],
    ['90s pop', { music: 'named' }],
    ['a sprinter friendly class', {}],
    // sv
    ['45 minuter, tre backar', { length: 45, climbs: 3 }],
    ['30 minuter intervaller med åtta spurter', { length: 30, intervals: 'some', sprints: 8 }],
    ['en halvtimme lugn distans', { length: 30, effort: 'easy', steady: true }],
    ['en timme och en kvart, tufft', { length: 75, effort: 'hard' }],
    ['en och en halv timme', { length: 90 }],
    ['1,5 timme utan musik', { length: 90, music: 'none' }],
    ['trekvart backpass', { length: 45, climbs: 'some' }],
    ['tre kvart intervallpass', { length: 45, intervals: 'some' }],
    ['fyrtiofem minuter, inga spurter', { length: 45, sprints: 0 }],
    ['20 min sprintpass', { length: 20, sprints: 'some' }],
    ['backintervaller, varje backe hårdare', { climbs: 'some', build: true }],
    ['tre långa backar och en slutspurt', { climbs: 3, finish: true }],
    ['spurt på slutet', { finish: true }],
    ['inte med några spurter, men fem klättringar', { sprints: 0, climbs: 5 }],
    ['en rolig klass med en spellista', { music: 'named' }],
    ['låt oss köra stegrande, medel', { build: true, effort: 'moderate' }],
    ['uthållighetspass på 40 minuter', { length: 40, steady: true }],
    ['45 minuter med 10 minuter uppvärmning', { length: 45 }],
    // da
    ['45 minutter, tre bakker', { length: 45, climbs: 3 }],
    ['en halv time, roligt', { length: 30 }],
    ['en halvtime uden musik', { length: 30, music: 'none' }],
    ['halvanden time udholdenhed', { length: 90, steady: true }],
    ['1,5 time hårdt', { length: 90, effort: 'hard' }],
    ['to timer med to bakker', { length: 120, climbs: 2 }],
    ['femogfyrre minutter, ingen spurter', { length: 45, sprints: 0 }],
    ['30 minutter intervaller med otte spurter', { length: 30, intervals: 'some', sprints: 8 }],
    ['bakketræning med stigende modstand', { climbs: 'some', build: true }],
    ['en let tur med musik', { effort: 'easy', music: 'named' }],
    ['hver bakke hårdere, spurt til sidst', { climbs: 'some', build: true, finish: true }],
    // mixed
    ['45 min spinning med tre backar, no music', { length: 45, climbs: 3, music: 'none' }],
    // nothing to read
    ['', {}],
    ['0 minutes', {}],
    ['a 5 min class', {}],
    ['3 x 15 min', {}],
    ['the last 10 minutes on the top of the climb', { climbs: 'some' }],
    ['no metal', {}],
  ])('%j', (text, expected) => {
    expect(read(text)).toEqual(expected)
  })

  it('bounds what is absurd', () => {
    expect(read('99999999 minutes, 999 climbs, 999 sprints')).toEqual({ length: 180, climbs: 10, sprints: 20 })
  })

  it('takes the sport from sportHint', () => {
    expect(readRide('a 30 min run').sport).toBe('running')
    expect(readRide('a ride').sport).toBe('cycling')
  })
})

const zones = (text: string) => sketchRide(text).profile.map(([zone]) => zone)
const seconds = (text: string) => sketchRide(text).profile.reduce((sum, [, sec]) => sum + sec, 0)

describe('what is assumed', () => {
  it('assumes what the words do not say, and never music', () => {
    expect(sketchRide('').assumed).toEqual({ length: 45, effort: 'moderate', intervals: 4 })
    expect(sketchRide('hills').assumed).toEqual({ length: 45, effort: 'moderate', climbs: 3 })
    expect(sketchRide('50 min hard, 2 climbs, sprints').assumed).toEqual({ sprints: 6 })
    expect(sketchRide('steady 45 min').assumed).toEqual({ effort: 'moderate' })
    expect(sketchRide('no sprints').assumed).toEqual({ length: 45, effort: 'moderate' })
  })
})

describe('the rough profile', () => {
  it.each<[string, number]>([
    ['45 minutes', 2700],
    ['20 min sprints', 1200],
    ['en timme', 3600],
    ['', 2700],
  ])('%j lasts %i seconds', (text, total) => {
    expect(seconds(text)).toBe(total)
  })

  it('draws the sprints asked for, a finish being one of them', () => {
    const sprints = (text: string) => zones(text).filter((zone) => zone === 7).length
    expect(sprints('45 min, 8 sprints, hard')).toBe(8)
    expect(sprints('45 min, 8 sprints and a sprint finish')).toBe(8)
    expect(sprints('45 min, sprint finish')).toBe(1)
    expect(sprints('45 min, no sprints')).toBe(0)
  })

  it('raises each effort when the ride builds', () => {
    const efforts = zones('45 min, 3 climbs, each harder').filter((zone) => zone > 3)
    expect(efforts).toEqual([...efforts].sort((a, b) => a - b))
    expect(new Set(efforts).size).toBeGreaterThan(1)
  })

  it('keeps a run within five zones', () => {
    expect(Math.max(...zones('a hard 30 min run with sprints and a sprint finish'))).toBe(5)
  })

  it('stays at zone two when steady', () => {
    expect(Math.max(...zones('steady 60 minutes'))).toBe(2)
  })
})

describe('any text', () => {
  const PIECES =
    'no inga ingen uden 0 1 3 7 45 999 1,5 - x to til and och og en a half halv kvart trekvart hour timme time timer h min sec climbs backar bakker sprints spurter intervals backpass finish slut harder hårdare each varje hard easy let steady zone 2 build up music musik run cycle twenty five tres femogfyrre . , ! warm last of på more'.split(
      ' ',
    )
  let state = 1662
  const next = (n: number) => {
    state = (state * 48271) % 2147483647 // a fixed seed: the same texts every run
    return state % n
  }
  const texts = Array.from({ length: 3000 }, () =>
    Array.from({ length: next(25) }, () => PIECES[next(PIECES.length)]).join(next(5) === 0 ? '' : ' '),
  )

  function check(text: string) {
    const { read: got, assumed, profile } = sketchRide(text)
    const length = got.length ?? assumed.length ?? NaN
    expect(length).toBeGreaterThanOrEqual(10)
    expect(length).toBeLessThanOrEqual(180)
    expect(profile.reduce((sum, [, sec]) => sum + sec, 0)).toBe(length * 60)
    expect(profile.length).toBeLessThan(200)
    const top = got.sport === 'running' ? 5 : 7
    expect(profile.filter(([zone, sec]) => !Number.isInteger(sec) || sec < 1 || !Number.isInteger(zone) || zone < 1 || zone > top)).toEqual([])
  }

  it('gives a valid, bounded profile', () => {
    for (const text of texts) check(text)
  })

  it.each(['10 min, 999 climbs, 999 sprints, 999 intervals', '9'.repeat(100_000), 'no '.repeat(50_000), '1 h '.repeat(50_000), 'a'.repeat(100_000), '\u0000🚴‍♀️ 45'])(
    'takes absurd input quickly (%#)',
    (text) => {
      const start = performance.now()
      check(text)
      expect(performance.now() - start).toBeLessThan(100)
    },
  )

  it('reads no further than its limit', () => {
    expect(read(' '.repeat(MAX_CHARS) + '45 min')).toEqual({})
  })
})
