import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { RidePart } from '../../lib/rideTimeline'
import { RideTimeline } from './RideTimeline'

const part = (id: string, added: boolean): RidePart => ({ id, title: id, quote: null, added, minutes: 10, level: 50, zone: 2 })

describe('the reading timeline outline', () => {
  it('dashes only what classbeat added; what was asked for has a solid outline', () => {
    const parts = [part('warmup', true), part('climb', false), part('cooldown', true)]
    const { container } = render(<RideTimeline parts={parts} cards={false} />)
    const outlines = [...container.querySelectorAll('.ride-outline')]
    expect(outlines.map((path) => path.getAttribute('stroke-dasharray'))).toEqual(['6 4', null, '6 4'])
  })
})

describe('the reading timeline on a phone', () => {
  const short = (id: string, minutes: number, zone: RidePart['zone']): RidePart => ({ id, title: id, quote: null, added: false, minutes, level: zone * 14, zone })
  const parts = [short('warm', 22, 2), short('a', 1, 4), short('b', 1, 1), short('c', 1, 5), short('end', 35, 1)]

  it('leaves out a start that has no room, by the width of its container', () => {
    const { container } = render(<RideTimeline parts={parts} cards={false} />)
    const labels = [...container.querySelectorAll('.tabular-nums span span')]
    // 0 and 22 always; the next three, a minute apart, only from a width where they do not run together.
    expect(labels.filter((label) => label.className === '').map((label) => label.textContent)).toEqual(['0′', '22′'])
    for (const label of labels) if (label.textContent === '23′') expect(label.className).toContain('hidden @min-')
  })

  it('draws the thin line down the sides of a very short part of a faint colour', () => {
    const { container } = render(<RideTimeline parts={parts} cards={false} />)
    expect(container.querySelector('.ride-hair')).not.toBeNull()
    const pale = render(<RideTimeline parts={parts} cards={false} pale />)
    expect(pale.container.querySelector('.ride-hair')).toBeNull()
  })
})
