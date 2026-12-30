import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fakeApi, json } from '../../../test/fakeApi'
import { later, settle } from '../../../test/openApp'
import { connectionsBody } from '../../../test/songFixtures'
import { useConnectionsView } from './useConnectionsView'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

it('keeps the newer read when an older, slow one answers last (#1652)', async () => {
  const answers = later()
  fakeApi({ 'GET /api/connections': answers.handler })
  const { result } = renderHook(() => useConnectionsView())
  await settle()
  act(() => { void result.current.load() })
  await settle()
  const [mowl] = connectionsBody().connections
  await answers.give(json({ connections: [] }), 1)
  expect(result.current.view?.mowl).toBeNull()
  await answers.give(json({ connections: [mowl] }), 0)
  expect(result.current.view?.mowl).toBeNull()
})
