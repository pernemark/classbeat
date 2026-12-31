import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { isReloading } from '../../lib/chunkReload'
import { settleCarried } from '../../lib/waitingWords'
import { useFrontBox } from './useFrontBox'

vi.mock('../../lib/chunkReload', () => ({ isReloading: vi.fn() }))
vi.mock('../../lib/waitingWords', async (original) => ({ ...(await original<object>()), settleCarried: vi.fn() }))

// #1688: only e2e/tests/chunk-failures.spec.ts caught the loss of this guard.
describe('the words a change of language brought along', () => {
  it.each([
    [true, 0],
    [false, 1],
  ])('are left for the next page while this one reloads: %s', (reloading, times) => {
    vi.mocked(settleCarried).mockClear()
    vi.mocked(isReloading).mockReturnValue(reloading)
    renderHook(() => useFrontBox({ current: null }))
    expect(settleCarried).toHaveBeenCalledTimes(times)
  })
})
