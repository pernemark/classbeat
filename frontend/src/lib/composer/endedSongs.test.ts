import { describe, expect, it } from 'vitest'
import { decodeComposerState } from '../../api/composerState'
import { en } from '../../i18n/en'
import { endedSongsKey } from './endedSongs'

/** The words for a class answer's `fill_songs`, read as the page reads it. */
const words = (failure: string | null, ended?: unknown): string | null => {
  const fill = { sketch_revision_id: 'r', attempt: 0, failure, ...(ended === undefined ? {} : { ended }) }
  const key = endedSongsKey(decodeComposerState({ fill_songs: fill }).fill)
  return key === null ? null : (en[key] as string)
}

describe('what is said when the songs of a sketch ended', () => {
  it('says nothing while nothing ended', () => {
    expect(words(null, null)).toBeNull()
    expect(endedSongsKey(null)).toBeNull()
  })

  it('says stopped only for what was stopped, and names what is gone', () => {
    expect(words('cancelled', { work: 'fill', how: 'stopped' })).toMatch(/^The song search was stopped\. The ride is kept/)
    expect(words('cancelled', { work: 'swap', how: 'stopped' })).toMatch(/swap was stopped\. The list you had is gone/)
    expect(words('cancelled', { work: 'change', how: 'stopped' })).toMatch(/change was stopped\. The song list you had is gone/)
    for (const work of ['swap', 'change']) {
      expect(words('cancelled', { work, how: 'failed' })).toMatch(/did not work\..* you had is gone/)
      expect(words('cancelled', { work, how: 'failed' })).not.toMatch(/stopped/)
    }
    expect(words('pool_too_small', { work: 'fill', how: 'failed' })).toMatch(/could not be found/)
  })

  it('says of a list that was cancelled or not approved in time that it is gone', () => {
    for (const work of ['fill', 'swap', 'change']) {
      expect(words('cancelled', { work, how: 'discarded' })).toMatch(/cancelled before you approved it\. It is gone/)
      expect(words('cancelled', { work, how: 'expired' })).toMatch(/not approved in time\. It is gone/)
    }
  })

  it('claims neither a stop nor a failure when an older server cannot tell them apart', () => {
    for (const unread of [undefined, null, { work: 'other', how: 'stopped' }, { work: 'fill', how: 'other' }]) {
      expect(words('cancelled', unread)).toMatch(/^There is no song list for this ride now/)
    }
    expect(words('expired')).toMatch(/not approved in time/)
    expect(words('invalid_output')).toMatch(/could not be found/)
  })
})
