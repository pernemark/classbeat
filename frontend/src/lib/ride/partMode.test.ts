import { describe, expect, it } from 'vitest'
import { partMode, type ModeInput } from './partMode_policy'

const READY: ModeInput = { current: true, beforeApproval: false, busy: false, running: false, soundless: false, edits: 'ready' }

describe('what the controls under the ride do for a class', () => {
  it.each<[string, Partial<ModeInput>, unknown]>([
    ['a draft that can be edited', {}, { kind: 'edit' }],
    ['a sketch, or a list that waits: only a wish, whatever the server says of edits', { beforeApproval: true }, { kind: 'wish' }],
    ['the same while its job is open', { beforeApproval: true, busy: true, edits: 'unread' }, { kind: 'wish' }],
    ['an older version', { current: false }, { kind: 'none' }],
    ['an older version of a class that waits', { current: false, beforeApproval: true }, { kind: 'none' }],
    ['not known yet', { edits: 'unread' }, { kind: 'none' }],
    ['a class that could not be read after a press', { edits: 'failed' }, { kind: 'off', why: 'unread' }],
    ['a job', { busy: true }, { kind: 'off', why: 'busy' }],
    ['a running class', { running: true, edits: 'unread' }, { kind: 'off', why: 'running' }],
    ['a class with no music', { soundless: true, edits: 'unread' }, { kind: 'off', why: 'soundless' }],
    ['a draft with no map', { edits: { reason: 'edit_unavailable' } }, { kind: 'off', why: 'older' }],
    ['a map that was too large', { edits: { reason: 'map_too_large' } }, { kind: 'off', why: 'older' }],
    ['music that expired', { edits: { reason: 'music_changed' } }, { kind: 'off', why: 'music_changed' }],
    ['a mix that is not applied', { edits: { reason: 'mix_not_applied' } }, { kind: 'off', why: 'mix_not_applied' }],
    ['a reason it does not know', { edits: { reason: 'new' } }, { kind: 'off', why: 'other' }],
  ])('%s', (_, change, mode) => {
    expect(partMode({ ...READY, ...change })).toEqual(mode)
  })
})
