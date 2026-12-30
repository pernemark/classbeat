import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StallGuard } from './stallGuard'

const LIMIT = 35_000

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

function armed() {
  const el = { paused: false, currentTime: 0 }
  const stuck = vi.fn()
  const guard = new StallGuard(LIMIT)
  guard.arm(el, stuck)
  return { el, stuck, guard, hear: (type: string) => { guard.hear(type, el, stuck) } }
}

describe('the limit on an element that brings no sound', () => {
  it('says so once at the limit, when nothing at all was heard', async () => {
    const { stuck } = armed()
    await vi.advanceTimersByTimeAsync(LIMIT - 1)
    expect(stuck).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(LIMIT * 3)
    expect(stuck).toHaveBeenCalledOnce()
  })

  it.each(['playing', 'ended', 'error'])('%s ends the wait', async (type) => {
    const { stuck, hear } = armed()
    hear(type)
    await vi.advanceTimersByTimeAsync(LIMIT)
    expect(stuck).not.toHaveBeenCalled()
  })

  it('sound that comes on ends it; the place a seek went to does not', async () => {
    const still = armed()
    still.hear('timeupdate')
    await vi.advanceTimersByTimeAsync(LIMIT)
    expect(still.stuck).toHaveBeenCalledOnce()
    const moves = armed()
    moves.el.currentTime = 0.3
    moves.hear('timeupdate')
    await vi.advanceTimersByTimeAsync(LIMIT)
    expect(moves.stuck).not.toHaveBeenCalled()
  })

  it('a stall while it plays starts the limit, and more of them do not put it off', async () => {
    const { stuck, hear } = armed()
    hear('playing')
    hear('waiting')
    await vi.advanceTimersByTimeAsync(LIMIT - 1000)
    hear('stalled')
    await vi.advanceTimersByTimeAsync(1000)
    expect(stuck).toHaveBeenCalledOnce()
  })

  it('says nothing of an element that was paused, or let go of', async () => {
    const paused = armed()
    paused.el.paused = true
    const cleared = armed()
    cleared.guard.clear()
    await vi.advanceTimersByTimeAsync(LIMIT)
    expect(paused.stuck).not.toHaveBeenCalled()
    expect(cleared.stuck).not.toHaveBeenCalled()
  })
})
