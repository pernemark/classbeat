import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getClass, getRevision, type ClassSummary, type Revision } from '../../api/classes'
import { CURRENT, draftServer, idOf } from '../../test/draftServer'
import { fakeApi } from '../../test/fakeApi'
import { CLASS_ID } from '../../test/jobFixtures'
import { settle } from '../../test/openApp'
import { usePartEdits } from './usePartEdits'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

/**
 * The page reads another tab's version in the same moment as Undo is pressed. `expected_current_id` does not
 * help then: it would name the version just read, and the undo would take back the other tab's change.
 */
it('an undo pressed as the class moves to another version takes back nothing', async () => {
  const server = draftServer()
  const api = fakeApi(server.routes)
  const read = async () => {
    const summary = await getClass(CLASS_ID)
    return { summary, revision: await getRevision(CLASS_ID, summary.currentRevisionId ?? '') }
  }
  const zone = (block: number, value: number) => server.change({ op: 'set', block, field: 'zone', value })
  void zone(1, 6)
  const mine = await read()
  void zone(0, 3) // the other tab
  const theirs = await read()
  server.state.current = 1
  const hook = renderHook(
    (p: { summary: ClassSummary; revision: Revision }) => usePartEdits({ summary: p.summary, version: { status: 'ready', revision: p.revision }, read: { failure: null, reading: false }, current: true, beforeApproval: false, saving: false, reload: () => undefined }),
    { initialProps: mine },
  )
  await settle()
  expect(hook.result.current.mode).toEqual({ kind: 'edit' })
  server.state.current = 2
  act(() => {
    hook.result.current.undo()
    hook.rerender(theirs)
  })
  await settle()
  expect(api.to('POST', CURRENT)).toEqual([])
  expect([server.state.current, hook.result.current.waiting]).toEqual([2, false])
  // On the version it names it is sent.
  act(() => {
    hook.result.current.undo()
  })
  await settle()
  expect(api.to('POST', CURRENT).map((c) => (c.body as { expected_current_id: string }).expected_current_id)).toEqual([idOf(2)])
})
