import { describe, expect, it } from 'vitest'
import type { SongList } from '../../api/songs'
import { shownClass } from './shownClass'

const revision = { name: 'Sketch', segments: [] }
const list = { id: 'L', status: 'waiting', songs: [], preview: { name: 'Designed', description: '', segments: [] } } as unknown as SongList
const base = { ready: true, list, revision, classTitle: 'Class', viewingId: 'v2', currentId: 'v2' }

describe('the class the column shows', () => {
  it.each<[string, Partial<Parameters<typeof shownClass>[0]>, string, string, boolean]>([
    ['a waiting list, when ready', {}, 'Designed', 'L', true],
    ['the version, when not ready', { ready: false }, 'Sketch', 'v2', true],
    ['the version, once the list is approved', { list: { ...list, status: 'approved' } }, 'Sketch', 'v2', true],
    ['the class, before the version is read', { list: null, revision: null }, 'Class', 'v2', false],
    ['an older version without the songs', { ready: false, viewingId: 'v1' }, 'Sketch', 'v1', false],
    ["the waiting list with its songs, also while an older version is viewed", { viewingId: 'v1' }, 'Designed', 'L', true],
    ['an older version without the songs of a list that designed nothing', { list: { ...list, preview: null }, viewingId: 'v1' }, 'Sketch', 'L', false],
  ])('is %s', (_, over, title, version, withSongs) => {
    const shown = shownClass({ ...base, ...over })
    expect([shown.title, shown.version, shown.rideSongs !== null]).toEqual([title, version, withSongs])
  })
})
