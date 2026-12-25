import { describe, expect, it } from 'vitest'
import { readRide, type RideReading } from './rideRead'

// #1662 (review B7): the number inside a group ("3 sets of 4 sprints") is never the class's count,
// whatever the group is called. "Flurb" is no word in any language.

type Read = Omit<RideReading, 'sport'>
type Row = [string, Read]

const check = (text: string, expected: Read) => expect(readRide(text)).toEqual({ sport: 'cycling', ...expected })

describe('a group before its parts', () => {
  it.each<Row>([
    // the reviewer's
    ['Jeg vil have 3 sæt med 4 spurter', { sprints: 'some' }],
    ['3 sæt af 8 spurter, 45 minutter', { length: 45, sprints: 'some' }],
    ['45 min med 3 blokke med 4 spurter', { length: 45, sprints: 'some' }],
    ['3 omgange med 4 spurter', { sprints: 'some' }],
    ['2 sæt med 3 bakker', { climbs: 'some' }],
    ['3 blok med 5 spurter', { sprints: 'some' }],
    ['3 serier med 4 spurter', { sprints: 'some' }],
    ['3 series of 4 sprints', { sprints: 'some' }],
    ['3 groups of 4 sprints', { sprints: 'some' }],
    ['two lots of 5 sprints', { sprints: 'some' }],
    // an invented noun
    ['3 flurbs of 4 sprints', { sprints: 'some' }],
    ['three hard flurbs with 4 climbs', { climbs: 'some' }],
    ['3 flurbar med 4 spurter', { sprints: 'some' }],
    ['tre flurbar av 4 backar', { climbs: 'some' }],
    ['3 flurbar à 4 spurter', { sprints: 'some' }],
    ['3 flurber af 4 bakker', { climbs: 'some' }],
    ['to flurber med 4 spurter', { sprints: 'some' }],
    ['3 flurbs x 4 sprints', { sprints: 'some' }],
    ['3 flurbs: 4 sprints', { sprints: 'some' }],
    ['3 flurbs 4 sprints', { sprints: 'some' }],
    ['3 flurbs of 4 x 30 sec sprints', { sprints: 'some' }],
    ['3 flurbs with 2 climbs and 4 sprints', { climbs: 'some', sprints: 'some' }],
    ['a couple of flurbs of 4 sprints', { sprints: 'some' }],
    ['et par sæt med 4 spurter', { sprints: 'some' }],
    // each with a length
    ['three 10 minute flurbs with 4 sprints', { sprints: 'some' }],
    ['3 x 10 min med 4 spurter', { sprints: 'some' }],
    // no noun
    ['3 times 4 sprints', { sprints: 'some' }],
    ['whack in 3 x 4 sprints', { sprints: 'some' }],
  ])('%j', check)
})

describe('a group after its parts', () => {
  it.each<Row>([
    ['4 spurter i 3 omgange', { sprints: 'some' }],
    ['4 spurter i to omgange', { sprints: 'some' }],
    ['4 spurter i 3 omgångar', { sprints: 'some' }],
    ['4 sprints in 3 rounds', { sprints: 'some' }],
    ['4 sprints in 3 flurbs', { sprints: 'some' }],
    ['4 sprints in both flurbs', { sprints: 'some' }],
    ['4 sprints in all 3 flurbs', { sprints: 'some' }],
    ['4 backar på 3 flurbar', { climbs: 'some' }],
    ['4 bakker i 3 flurber', { climbs: 'some' }],
    ['4 sprints x 3', { sprints: 'some' }],
    ['4 sprints 3 times', { sprints: 'some' }],
    ['4 sprints per flurb', { sprints: 'some' }],
    ['4 spurter pr omgang', { sprints: 'some' }],
    // "each" is doubt, as before
    ['4 sprints in each of 3 rounds', {}],
  ])('%j', check)
})

describe('one part counted twice', () => {
  it.each<Row>([
    ['3 climbs in the first half and 3 in the second', { climbs: 'some' }],
    ['3 climbs in the first half, 3 in the second', { climbs: 'some' }],
    ['3 climbs in the first half and 3 climbs in the second', { climbs: 'some' }],
    ['3 in the first half and 3 climbs in the second', { climbs: 'some' }],
    ['3 climbs, 3 climbs', { climbs: 'some' }],
    ['4 sprints and one at the end', { sprints: 'some' }],
    ['3 backar i början och 3 på slutet', { climbs: 'some' }],
    ['3 backar i första halvan och 3 i andra', {}],
    ['3 bakker i starten og 3 i midten', { climbs: 'some' }],
  ])('%j', check)
})

describe('no group', () => {
  it.each<Row>([
    ['45 min with 3 climbs', { length: 45, climbs: 3 }],
    ['3 climbs with 4 sprints', { climbs: 3, sprints: 4 }],
    ['3 backar med 4 spurter', { climbs: 3, sprints: 4 }],
    ['3 bakker med 4 spurter', { climbs: 3, sprints: 4 }],
    ['3 climbs and 4 sprints', { climbs: 3, sprints: 4 }],
    ['45 min 3 climbs 4 sprints', { climbs: 3, sprints: 4 }],
    ['1 hour 30 min with 3 climbs', { length: 90, climbs: 3 }],
    ['to timer med 4 bakker', { length: 120, climbs: 4 }],
    ['a zone 2 ride with 3 climbs', { climbs: 3, steady: true }],
    ['my 6:30 class with 3 climbs', { climbs: 3 }],
    ['at 6 pm with 3 climbs', { climbs: 3 }],
    ['80s rock with 3 climbs', { climbs: 3, music: 'named' }],
    ['I want to spin with 4 climbs', { climbs: 4 }],
    ['I want to go up with 4 climbs', { climbs: 4 }],
    ['zone 2 riding with 3 climbs', { climbs: 3, steady: true }],
    ['5 to 7 sprints', { sprints: 'some' }],
    ['8 sprints x 30 sec', { sprints: 8 }],
    ['6 climbs in my class', { climbs: 6 }],
    ['4 sprints per class', { sprints: 4 }],
    ['sæt 8 x 30 sekunders spurter op', { sprints: 8 }],
  ])('%j', check)
})

describe('a length inside a group', () => {
  it.each<Row>([
    ['3 blokke af 10 minutter', {}],
    ['3 blokke af 20 minutter', {}],
    ['3 flurbs of 20 minutes', {}],
    ['3 flurbar på 20 minuter', {}],
    ['3 flurber med 20 minutter', {}],
    ['three 20 minute flurbs', {}],
    ['20 min x 3', {}],
    ['20 minutter i 3 omgange', {}],
    ['20 minutes per flurb', {}],
    ['a 60 min class, 3 flurbs of 20 minutes', { length: 60 }],
  ])('is not the class: %j', check)

  it.each<Row>([
    ['ett pass på 45 minuter', { length: 45 }],
    ['we are 12 riders 45 min', { length: 45 }],
    ['zone 2 for 45 min', { length: 45, steady: true }],
  ])('is the class: %j', check)
})
