import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { rideShape } from '../../lib/rideShape'
import { RideDrawing } from './RideDrawing'

// A 3 px part between two longer ones, the middle one taller, then a neighbour of its zone.
const SHAPE = rideShape(
  [
    { length: 48, level: 0.25, zone: 2 },
    { length: 3, level: 1, zone: 6 },
    { length: 25, level: 0.25, zone: 2 },
    { length: 24, level: 0.25, zone: 2 },
  ],
  { width: 100, base: 100, rise: 80, slant: 2, narrowest: 100, line: 3 },
)

const draw = (props: { faint?: (i: number) => boolean; seams?: boolean }) =>
  render(
    <svg>
      <RideDrawing shape={SHAPE} line={3} fill={(i) => `fill-${String(i)}`} {...props} />
    </svg>,
  ).container

describe('RideDrawing', () => {
  it('lays a casing under every outline, a px wider on each side than the ink', () => {
    const groups = [...draw({}).querySelectorAll('.ride-drawing > g')]
    expect(groups.length).toBeGreaterThan(0)
    for (const group of groups) {
      const casing = group.querySelector('.ride-casing')!
      const ink = group.querySelector('.ride-outline')!
      expect(ink).toHaveAttribute('stroke-width', '3')
      expect(casing).toHaveAttribute('stroke-width', '5')
      expect(casing).toHaveClass('stroke-ride-casing')
      expect(casing.getAttribute('d')).toBe(ink.getAttribute('d'))
      expect(casing.compareDocumentPosition(ink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('draws a hairline beside each bare side of a faint part, and none beside a strong one', () => {
    const narrow = (container: HTMLElement) => [...container.querySelector('.ride-drawing > g')!.querySelectorAll('.ride-hair')]
    const hairs = narrow(draw({ faint: (i) => i === 1 }))
    expect(hairs).toHaveLength(2)
    for (const hair of hairs) {
      expect(hair).toHaveClass('stroke-ride-hair')
      expect(hair).toHaveAttribute('stroke-width', '1')
    }
    expect(narrow(draw({ faint: () => false }))).toHaveLength(0)
  })

  it('draws the seam between neighbours of one zone only where asked', () => {
    expect(draw({ seams: true }).querySelector('.ride-seam')).toHaveClass('stroke-ride-ground')
    expect(draw({ seams: true }).querySelector('.ride-seam')).toHaveAttribute('stroke-width', '1')
    expect(draw({}).querySelector('.ride-seam')).toBeNull()
  })

  it('shows each outline for its own widths', () => {
    const groups = [...draw({}).querySelectorAll('.ride-drawing > g')].map((g) => g.getAttribute('class'))
    expect(groups).toEqual(['@min-[22rem]:hidden', 'hidden @min-[22rem]:inline'])
  })
})
