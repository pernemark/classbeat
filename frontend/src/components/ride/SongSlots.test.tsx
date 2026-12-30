import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReadySongs } from '../../lib/songMarks_calc'
import { SongSlots } from './SongSlots'

const songs = (positions: number[], over: Partial<ReadySongs> = {}): ReadySongs => ({ positions, of: 4, room: 4, counted: true, restarted: false, ...over })

const animate = vi.fn()
let calm = false
beforeEach(() => {
  Element.prototype.animate = animate
  vi.stubGlobal('matchMedia', () => ({ matches: !calm }))
})
afterEach(() => {
  delete (Element.prototype as Partial<Element>).animate
  vi.unstubAllGlobals()
  animate.mockReset()
  calm = false
})

const delays = () => animate.mock.calls.map((call) => (call[1] as KeyframeAnimationOptions).delay)

describe('SongSlots', () => {
  it('has the kept songs full from the start, and drops the next ones in one at a time', () => {
    const view = render(<SongSlots songs={songs([1, 2])} />)
    expect(animate).not.toHaveBeenCalled()
    view.rerender(<SongSlots songs={songs([1, 2, 3, 4])} />)
    expect(delays()).toEqual([0, 250])
  })

  it('moves nothing under reduced motion', () => {
    calm = true
    const view = render(<SongSlots songs={songs([1])} />)
    view.rerender(<SongSlots songs={songs([1, 2])} />)
    expect(animate).not.toHaveBeenCalled()
    expect(screen.getByTestId('song-slots').querySelectorAll('[data-filled="true"]')).toHaveLength(2)
  })

  it('fades the whole row when the stage is over with songs missing, and keeps it in place', () => {
    render(<SongSlots songs={songs([1], { counted: false })} />)
    const row = screen.getByTestId('song-slots')
    expect(row).toHaveClass('opacity-0')
    expect(row.children).toHaveLength(4)
  })

  it('keeps an unseen, empty row of the same slots when the work starts again', () => {
    const view = render(<SongSlots songs={songs([1, 2])} />)
    view.rerender(<SongSlots songs={songs([], { of: null, counted: false, restarted: true })} />)
    const row = screen.getByTestId('song-slots')
    expect(row).toHaveClass('opacity-0')
    expect(row.children).toHaveLength(4)
    expect(row.querySelectorAll('[data-filled="true"]')).toHaveLength(0)
  })

  it('draws nothing before the job has told of a song', () => {
    render(<SongSlots songs={songs([], { of: null, room: null, counted: false })} />)
    expect(screen.queryByTestId('song-slots')).toBeNull()
  })

  it('leaves a full row standing', () => {
    render(<SongSlots songs={songs([1, 2, 3, 4])} />)
    expect(screen.getByTestId('song-slots')).not.toHaveClass('opacity-0')
  })
})
