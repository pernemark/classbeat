import { describe, expect, it } from 'vitest'
import { readRide, type RideReading } from './rideRead'
import { DOUBTFUL, HELD_OUT, LOCALES } from '../test/rideSentences'

// #1662: the held-out sentences, written before the rule that weighs unknown words by the strength
// of the evidence, and committed before it. No word list is tuned to them: a wrong read here is
// mended by a rule, never by its word; a miss may stay. The corpus in `rideCorpus.test.ts` is
// frozen beside it and grew with the word lists, so only this file says how unseen text reads.

/** The stated fields that were read, and every field read that was not stated so. */
function measure(table: (typeof HELD_OUT)['en']) {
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
  it.each(LOCALES)('are never read wrongly in %s', (language) => {
    const [plain, doubtful] = [HELD_OUT[language], DOUBTFUL[language]]
    expect(plain.length).toBeGreaterThanOrEqual(20)
    expect(doubtful.length).toBeGreaterThanOrEqual(20)
    const { share, stated, found, missed, wrong } = measure([...plain, ...doubtful.map((text): [string, object] => [text, {}])])
    console.info(`${language}: ${found}/${stated} stated fields read (${(share * 100).toFixed(1)} %), ${wrong.length} wrong`, { missed, wrong })
    expect(wrong).toEqual([])
    expect(share).toBeGreaterThanOrEqual(REACHED[language])
  })
})
