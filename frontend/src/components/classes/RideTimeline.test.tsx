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
