import { act, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { countSlow } from '../api/slow'
import { SlowUnder } from './Loading'

// #1688: the frame's header stays in view only while there is a line under it.
describe('SlowUnder', () => {
  it('is out of the way until a write is slow, and sticks while the line is there', () => {
    const { container } = render(
      <SlowUnder>
        <header>top</header>
      </SlowUnder>,
    )
    const frame = container.querySelector('[data-frame-top]')!
    expect(frame.className).toBe('contents')
    let stop = () => {}
    act(() => {
      stop = countSlow()
    })
    expect(frame.className).toBe('sticky top-0 z-20')
    // One line of text-sm (21 px), 2 px around it and the border: within the page's 24 px of padding.
    expect(screen.getByRole('status').className).toContain('py-px')
    act(() => {
      stop()
    })
    expect(frame.className).toBe('contents')
    expect(screen.queryByRole('status')).toBeNull()
  })
})
