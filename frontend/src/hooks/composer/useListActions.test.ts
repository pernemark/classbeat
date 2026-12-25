import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClassSummary } from '../../api/classes'
import type { Song, SongList } from '../../api/songs'
import { fakeApi, json, reason } from '../../test/fakeApi'
import { jobBody } from '../../test/jobFixtures'
import { useListActions } from './useListActions'

// The guard of `onApprove` itself, whatever the page shows: one approval of a list, and none once it is held.
const approval = (listId: string) => ({ jobId: 'j1', listId, contentHash: 'h1', classRevisionId: 'r1' })
const list = (id: string) => ({ id, jobId: 'j1' }) as unknown as SongList
const summary = { songs: { jobId: 'j1' } } as unknown as ClassSummary

function actions(approve: () => unknown) {
  const api = fakeApi({ 'GET /api/auth/session': { authenticated: true, csrf_token: 'c' }, 'POST /api/jobs/j1/approve': approve, 'POST /api/classes/c1/swap-songs': { job_id: 'j2' } })
  const read = { reload: vi.fn(), changed: vi.fn() }
  const { result, rerender } = renderHook(({ id }) => useListActions('c1', summary, list(id), read), { initialProps: { id: 'l1' } })
  return { result, rerender, read, sent: () => api.to('POST', '/api/jobs/j1/approve').length }
}
const taken = () => json(jobBody('running'))

describe('approving a list', () => {
  beforeEach(() => { sessionStorage.clear() })
  afterEach(() => { vi.unstubAllGlobals() })

  it('is done once: not again while it is on its way, nor after it was taken', async () => {
    const { result, read, sent } = actions(taken)
    let both: boolean[] = []
    await act(async () => { both = await Promise.all([result.current.onApprove(approval('l1')), result.current.onApprove(approval('l1'))]) })
    expect(both).toEqual([true, false])
    await act(async () => { expect(await result.current.onApprove(approval('l1'))).toBe(false) })
    expect(sent()).toBe(1)
    expect(result.current.asked).toBe('accepted')
    expect(read.changed).toHaveBeenCalledTimes(1)
  })

  it('may be asked again after a refusal, which reads the class', async () => {
    let tries = 0
    const { result, read, sent } = actions(() => (++tries === 1 ? reason(409, 'busy') : taken()))
    await act(async () => { expect(await result.current.onApprove(approval('l1'))).toBe(false) })
    expect(result.current.asked).toBeNull()
    expect(result.current.approveError).not.toBeNull()
    expect(read.changed).toHaveBeenCalledTimes(1)
    await act(async () => { expect(await result.current.onApprove(approval('l1'))).toBe(true) })
    expect(sent()).toBe(2)
  })

  it('is not done for a list a swap has replaced', async () => {
    const { result, sent } = actions(taken)
    await act(async () => { result.current.onSwap({ position: 1 } as Song); await new Promise((r) => setTimeout(r, 10)) })
    expect(result.current.asked).toBe('replaced')
    await act(async () => { expect(await result.current.onApprove(approval('l1'))).toBe(false) })
    expect(sent()).toBe(0)
  })

  it('keeps what was asked, and its refusal, with the list it was for', async () => {
    const { result, rerender } = actions(() => reason(409, 'superseded'))
    await act(async () => { await result.current.onApprove(approval('l1')) })
    expect(result.current.approveError).not.toBeNull()
    rerender({ id: 'l2' })
    expect(result.current.approveError).toBeNull()
    expect(result.current.asked).toBeNull()
  })
})
