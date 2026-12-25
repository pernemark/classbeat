import { afterEach, describe, expect, it, vi } from 'vitest'
import { DAY_MS } from './dayStore'
import { MAX_REQUEST } from './startRequest'
import { CARRY_MS, carriedWords, carryWords, forgetWords, hasWaitingWords, keepForSignedIn, keepWords, recallWords, returnToWords, sweepWords } from './waitingWords'

// ADR 0043 section 6 (#1663): the front page's words, in this browser only and for at most 24 hours.

const KEY = 'classbeat.words'
const raw = () => window.localStorage.getItem(KEY)
const put = (value: unknown) => {
  window.localStorage.setItem(KEY, typeof value === 'string' ? value : JSON.stringify(value))
}

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
})

describe('the waiting words', () => {
  it('are kept as they were written, under one key, for 24 hours', () => {
    expect(keepWords(' 3 climbs,\n hard ', 1000)).toBe(true)
    expect(Object.keys(window.localStorage)).toEqual([KEY])
    expect(window.sessionStorage).toHaveLength(0)
    expect(recallWords(1000)).toBe(' 3 climbs,\n hard ')
    expect(recallWords(1000 + DAY_MS - 1)).toBe(' 3 climbs,\n hard ')
    expect(recallWords(1000 + DAY_MS)).toBeNull()
    expect(hasWaitingWords(1000 + DAY_MS - 1)).toBe(true)
    expect(hasWaitingWords(1000 + DAY_MS)).toBe(false)
  })

  it('are not recalled when the clock was set back', () => {
    keepWords('3 climbs', 5000)
    expect(recallWords(4999)).toBeNull()
  })

  it('are the newest ones; an empty box takes nothing away', () => {
    keepWords('first', 1)
    keepWords('second', 2)
    expect(keepWords('  \n', 3)).toBe(false)
    expect(recallWords(4)).toBe('second')
  })

  it('are never longer than the box', () => {
    keepWords('x'.repeat(MAX_REQUEST + 5), 1)
    expect(recallWords(2)).toHaveLength(MAX_REQUEST)
  })

  it.each([
    ['not JSON', '{'],
    ['null', 'null'],
    ['a list', []],
    ['a number for words', { words: 3, at: 1 }],
    ['an object for words', { words: { a: 1 }, at: 1 }],
    ['nothing but space', { words: '  ', at: 1 }],
    ['too long', { words: 'x'.repeat(MAX_REQUEST + 1), at: 1 }],
    ['no time', { words: 'hello' }],
    ['a time in words', { words: 'hello', at: '1' }],
    ['no time at all', { words: 'hello', at: null }],
  ])('%s is no words, and is swept away', (_, value) => {
    put(value)
    expect(recallWords(5)).toBeNull()
    sweepWords(5)
    expect(raw()).toBeNull()
  })

  it('are swept only when they can no longer be used', () => {
    keepWords('3 climbs', 1000)
    sweepWords(1000 + DAY_MS - 1)
    expect(raw()).not.toBeNull()
    sweepWords(1000 + DAY_MS)
    expect(raw()).toBeNull()
  })

  it('are gone once forgotten', () => {
    keepWords('3 climbs')
    forgetWords()
    expect(raw()).toBeNull()
  })

  it('never break a page whose storage is blocked or full', () => {
    const refuse = () => {
      throw new DOMException('no', 'QuotaExceededError')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(refuse)
    expect(keepWords('3 climbs')).toBe(false)
    expect(recallWords()).toBeNull()
    expect(() => {
      sweepWords()
      forgetWords()
    }).not.toThrow()
  })
})

describe('a change of language whose new page never opens', () => {
  it('leaves the newer words, and the earlier ones are not kept inside them past the next visit', () => {
    keepWords('earlier', 1000)
    carryWords('newer', 5000)
    sweepWords(5000 + CARRY_MS - 1)
    expect(raw()).toContain('earlier') // the new page may still be on its way
    sweepWords(5000 + CARRY_MS)
    expect(raw()).not.toContain('earlier')
    expect(recallWords(5000 + DAY_MS - 1)).toBe('newer')
    expect(recallWords(5000 + DAY_MS)).toBeNull()
    window.sessionStorage.clear()
  })

  it('and a second one keeps what was kept before the first', () => {
    keepWords('earlier', 1000)
    carryWords('newer', 5000)
    carryWords('newest', 6000)
    expect(carriedWords(6001)).toEqual({ words: 'newest', before: { words: 'earlier', at: 1000 } })
    window.sessionStorage.clear()
  })
})

describe('the visitor who is signed in already', () => {
  it('finds the words of the box on the start page; an empty box changes nothing', () => {
    keepForSignedIn('two climbs')
    expect(recallWords()).toBe('two climbs')
    keepForSignedIn('')
    expect(recallWords()).toBe('two climbs')
  })
})

describe('where a sign-in goes', () => {
  it('is the start page while words wait, by its path alone, unless the link asked for another page', () => {
    expect(returnToWords(null)).toBeNull()
    keepWords('3 climbs & secret')
    expect(returnToWords(null)).toBe('/classes/new')
    expect(returnToWords('/account')).toBe('/account')
  })
})
