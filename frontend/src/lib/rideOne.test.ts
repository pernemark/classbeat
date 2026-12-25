import { describe, expect, it } from 'vitest'
import { readRide, type RideReading } from './rideRead'

// #1662: "a", "one", "ett" and "et" are a number in some places and only an article in others. Each
// place where one stands is decided here, on purpose.

type Read = Omit<RideReading, 'sport'>
type Table = [string, Read][]

const check = (text: string, expected: Read) => expect(readRide(text)).toEqual({ sport: 'cycling', ...expected })

describe('one part', () => {
  it.each<Table[number]>([
    ['a climb', { climbs: 1 }],
    ['one long climb', { climbs: 1 }],
    ['whack in one long climb', { climbs: 1 }],
    ['one 5 min climb', { climbs: 1 }],
    ['1 x 5 min climb', { climbs: 1 }],
    ['one climb in my class', { climbs: 1 }],
    ['a climb and a hill session', { climbs: 1 }],
    ['a 45 minute ride with a climb', { length: 45, climbs: 1 }],
    ['one 45 minute class with one climb', { length: 45, climbs: 1 }],
    ['ett 45 minuters pass med en backe', { length: 45, climbs: 1 }],
    ['ett pass med ett intervall', { intervals: 1 }],
    ['et 45 minutters hold med en bakke', { length: 45, climbs: 1 }],
  ])('is counted in %j', check)

  it.each<Table[number]>([
    // it is the class's
    ['one hill session', { climbs: 'some' }],
    ['one hard interval class', { intervals: 'some' }],
    ['1 hill class', { climbs: 'some' }],
    ['a hill repeats session', { climbs: 'some' }],
    ['an interval and sprint class', { intervals: 'some', sprints: 'some' }],
    ['one backpass', { climbs: 'some' }],
    ['ett intervall och spurtpass', { intervals: 'some', sprints: 'some' }],
    ['et interval hold', { intervals: 'some' }],
    ['whack in one hill focused class', {}],
    // it is the duration's
    ['a 5 min climb', { climbs: 'some' }],
    ['ett 5 minuters intervall', { intervals: 'some' }],
    ['et 5 minutters interval', { intervals: 'some' }],
    // it stands before a plural
    ['one sprints', { sprints: 'some' }],
    ['one 30 min hill repeats', { climbs: 'some' }],
    ['one to three climbs', { climbs: 'some' }],
  ])('is not counted in %j', check)
})

describe('several', () => {
  it.each<Table[number]>([
    ['a 3 climb class', { climbs: 3 }],
    ['6 hillreps', { climbs: 6 }],
    ['2 one minute climbs', { climbs: 2 }],
    ['8 x one minute sprints', { sprints: 8 }],
    ['one minute sprints', { sprints: 'some' }],
    // classes, not parts
    ['två backpass', { climbs: 'some' }],
    ['två backpass i veckan', {}],
    ['three 45 min hill classes', {}],
  ])('of parts or of classes: %j', check)
})

describe('one hour, one quarter', () => {
  it.each<Table[number]>([
    ['an hour', { length: 60 }],
    ['one hour', { length: 60 }],
    ['en timme', { length: 60 }],
    ['en time', { length: 60 }],
    ['1 time', { length: 60 }],
    ['en times pas', { length: 60 }],
    ['ett pass på en halvtimme', { length: 30 }],
    ['1,5 timer', { length: 90 }],
    ['to timer', { length: 120 }],
    ['three quarters of an hour', { length: 45 }],
    ['et kvarter', { length: 15 }],
    ['forty one minutes', { length: 41 }],
    ['fyrtio ett minuter', { length: 41 }],
    ['1h30', { length: 90 }],
    ['1 h ett backpass', { length: 60, climbs: 'some' }],
  ])('is a length in %j', check)

  it.each<Table[number]>([
    ['one time only, three climbs', { climbs: 3 }],
    ['a time slot at noon', {}],
    ['1 time trial', {}],
    ['a timer on the screen', {}],
    ['we ride three times a week', {}],
    ['a quarter of the class easy', { effort: 'easy' }],
    ['three quarters of the class with music', { music: 'named' }],
    ['trekvart av passet med musik', { music: 'named' }],
    ['1h 3 climbs', { climbs: 3 }],
    // a bound, or a time until the class
    ['up to an hour', {}],
    ['up to half an hour', {}],
    ['upp till en timme', {}],
    ['op til en halvtime', {}],
    ['up to a half hour', {}],
    ['my class is in an hour', {}],
    ['my class is in half an hour', {}],
    ['in 45 minutes', {}],
  ])('is no length in %j', check)

  it('leaves "build up to a climb" a wish', () => {
    check('build up to a climb', { build: true, climbs: 1 })
  })
})
