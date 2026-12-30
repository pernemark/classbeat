import { describe, expect, it } from 'vitest'
import { decodeComposerState } from '../../api/composerState'
import { en } from '../../i18n/en'
import { workspaceDa } from '../../i18n/workspace.da'
import { workspaceSv } from '../../i18n/workspace.sv'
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

  it('says that nothing was used up only where no change was spent', () => {
    const used = { en: /nothing was used up/i, sv: /inget har gått åt/i, da: /intet er brugt/i }
    for (const [lang, words] of [['en', en], ['sv', workspaceSv], ['da', workspaceDa]] as const) {
      const says = (failure: string, ended: unknown) =>
        used[lang].test(words[endedSongsKey(decodeComposerState({ fill_songs: { sketch_revision_id: 'r', failure, ended } }).fill) as 'cw.fill.none'] as string)
      for (const how of ['discarded', 'expired']) {
        expect(says('cancelled', { work: 'fill', how })).toBe(true)
        expect(says('cancelled', { work: 'swap', how })).toBe(false)
        expect(says('cancelled', { work: 'change', how })).toBe(false)
      }
      expect(says('cancelled', { work: 'swap', how: 'stopped' })).toBe(true)
      expect(says('cancelled', null)).toBe(false) // an older server: it can have been a swap's list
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
