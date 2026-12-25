import { describe, expect, it } from 'vitest'
import { readRide, type RideReading } from './rideRead'
import { LOCALES, PLAIN } from '../test/rideSentences'

// #1662: plain requests, typed the way instructors type them. Each line says what a person would say
// it states. The measure: at least 90 % of those fields are read, and none is read wrongly. Missing
// is the price of the doubt gate; `rideSketch.test.ts` holds what must never be read.

/** The stated fields that were read, and every field read that was not stated so. */
function measure(corpus: (typeof PLAIN)['en']) {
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
  it.each(LOCALES)('are read in %s: nine stated fields in ten, none wrongly', (language) => {
    const corpus = PLAIN[language]
    expect(corpus.length).toBeGreaterThanOrEqual(25)
    const { share, stated, found, missed, wrong } = measure(corpus)
    console.info(`${language}: ${found}/${stated} stated fields read (${(share * 100).toFixed(1)} %), ${wrong.length} wrong`, missed)
    expect(wrong).toEqual([])
    expect(share, missed.join('\n')).toBeGreaterThanOrEqual(0.9)
  })
})
