import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CLASS_PATH } from '../../test/classFixtures'
import { fakeApi, reason } from '../../test/fakeApi'
import { CLASS_ID, SESSION_ROUTES } from '../../test/jobFixtures'
import { useSendMessage } from './useSendMessage'

// The server's `busy` to a stored message (#1688): nothing was stored, so the message is refused, not lost.

const POST = `POST ${CLASS_PATH}/pending-messages`

describe('useSendMessage', () => {
  it('takes a 503 busy as not stored, says so, and sends the same message again under its id', async () => {
    const api = fakeApi({ ...SESSION_ROUTES, [POST]: () => reason(503, 'busy') })
    const news = { sending: vi.fn(), stored: vi.fn(), refused: vi.fn(), lost: vi.fn() }
    const { result } = renderHook(() => useSendMessage(CLASS_ID, news))
    for (let press = 0; press < 2; press += 1) {
      await act(async () => {
        expect(await result.current.send('Longer warm-up')).toBe(false)
      })
    }
    expect(result.current.error).toBe('The server is busy. Try again in a few seconds.')
    expect(news.refused).toHaveBeenCalledTimes(2)
    expect(news.lost).not.toHaveBeenCalled()
    const ids = api.to('POST', `${CLASS_PATH}/pending-messages`).map((c) => (c.body as { message_id: string }).message_id)
    expect(ids).toHaveLength(2)
    expect(ids[1]).toBe(ids[0])
  })
})
