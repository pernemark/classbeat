import { describe, expect, it } from 'vitest'
import type { ClassSummary } from '../../api/classes'
import type { SongList } from '../../api/songs'
import { approvalOf, sheetState, type Approval } from './approval_model'

const OPENED: Approval = { jobId: 'j1', listId: 'l1', contentHash: 'h1', classRevisionId: 'r1' }
const GO = { kind: 'approve', wait: null } as const
const summary = (jobId: string | null) => ({ currentRevisionId: 'r1', songs: { jobId } }) as unknown as ClassSummary
const list = (over: object = {}) => ({ id: 'l1', status: 'waiting', jobId: null, contentHash: 'h1', ...over }) as unknown as SongList

describe('what an approval names', () => {
  it('is the list, its hash, its job and the class revision it was shown for', () => {
    expect(approvalOf(summary('j1'), list())).toEqual(OPENED)
    expect(approvalOf(summary('j1'), list({ jobId: 'j2' }))?.jobId).toBe('j2')
  })

  it.each([
    ['no list', summary('j1'), null],
    ['a list that does not wait', summary('j1'), list({ status: 'approved' })],
    ['no job', summary(null), list()],
  ])('is nothing with %s', (_, cls, held) => {
    expect(approvalOf(cls, held)).toBeNull()
  })
})

describe('the sheet over a class that changes', () => {
  it('may approve only what it was opened for', () => {
    expect(sheetState(null, OPENED, GO)).toBe('closed')
    expect(sheetState(OPENED, { ...OPENED }, GO)).toBe('open')
  })

  it.each<[string, Partial<Approval>]>([
    ['the list', { listId: 'l2' }],
    ['the content hash', { contentHash: 'h2' }],
    ['the job', { jobId: 'j2' }],
    ['the class revision', { classRevisionId: 'r2' }],
  ])('has changed when %s is another', (_, over) => {
    expect(sheetState(OPENED, { ...OPENED, ...over }, GO)).toBe('changed')
  })

  it('has changed when nothing waits any more or the next step is another', () => {
    expect(sheetState(OPENED, null, GO)).toBe('changed')
    expect(sheetState(OPENED, OPENED, { kind: 'none' })).toBe('changed')
    expect(sheetState(OPENED, OPENED, { kind: 'save', wait: null })).toBe('changed')
  })

  it.each(['message', 'checking', 'checkFailed', 'replaced', 'approving', 'running', 'paused'] as const)('is held while the step waits: %s', (wait) => {
    expect(sheetState(OPENED, OPENED, { kind: 'approve', wait })).toBe('held')
  })
})
