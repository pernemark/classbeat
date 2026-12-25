import { describe, expect, it } from 'vitest'
import { VIEW_W, xOf } from './geometry'
import { gripTargets } from './gripTargets'

/** Boundaries at `px` on a timeline `screen` px wide, as targets in screen px. */
function onScreen(px: number[], screen: number) {
  const unit = VIEW_W / screen
  return gripTargets(px.map((x) => x * unit), unit, VIEW_W).map((t) => ({
    x: t.x / unit,
    from: t.from / unit,
    to: t.to / unit,
    left: t.left / unit,
    right: t.right / unit,
  }))
}

describe('the targets of the boundary grips', () => {
  it.each([254, 324, 1180])('is 44 px around a boundary with room, on a timeline %i px wide', (screen) => {
    const [target] = onScreen([100], screen)
    expect(target!.from).toBeCloseTo(78)
    expect(target!.to).toBeCloseTo(122)
    expect(target!.right - target!.left).toBeCloseTo(10)
  })

  it('stays 44 px and on the drawing at its two ends', () => {
    const [first, last] = onScreen([3, 251], 254)
    expect([first!.from, first!.to]).toEqual([expect.closeTo(0), expect.closeTo(44)])
    expect([last!.from, last!.to]).toEqual([expect.closeTo(210), expect.closeTo(254)])
  })

  it('is cut halfway to a neighbour, and only on that side', () => {
    const [a, b, c] = onScreen([50, 60, 200], 254)
    expect([a!.from, a!.to]).toEqual([expect.closeTo(28), expect.closeTo(55)])
    expect([b!.from, b!.to]).toEqual([expect.closeTo(55), expect.closeTo(82)])
    expect([c!.from, c!.to]).toEqual([expect.closeTo(178), expect.closeTo(222)])
  })

  it('takes every press for the nearest boundary, whatever the distances', () => {
    // Blocks of 10 min, then 60, 20, 5 and 1 s, then 10 min; the last boundary is 2 s from the end.
    const ends = [600, 660, 680, 685, 686, 1286]
    const unit = VIEW_W / 254
    const xs = ends.map((sec) => xOf(1_288_000, sec * 1000))
    const targets = gripTargets(xs, unit, VIEW_W)
    let taken = 0
    for (let at = 0; at <= VIEW_W; at += 0.13) {
      const hit = targets.flatMap((t, i) => (at > t.from && at < t.to ? [i] : []))
      expect(hit.length).toBeLessThanOrEqual(1)
      if (hit[0] === undefined) continue
      taken++
      expect(Math.abs(xs[hit[0]]! - at)).toBeCloseTo(Math.min(...xs.map((x) => Math.abs(x - at))))
    }
    expect(taken).toBeGreaterThan(1000)
  })

  it('draws each grip inside its own target, with a gap to the next', () => {
    const targets = onScreen([3, 7, 8, 40, 40.5, 250, 252], 254)
    for (const [i, t] of targets.entries()) {
      expect(t.left).toBeGreaterThan(t.from)
      expect(t.right).toBeLessThan(t.to)
      expect(t.right).toBeGreaterThan(t.left)
      if (i > 0) expect(t.left).toBeGreaterThan(targets[i - 1]!.right)
    }
  })

  it('shares one place between two boundaries, a side each; a third between them has no target', () => {
    const [a, b] = onScreen([100, 100], 254)
    expect([a!.from, a!.to, a!.left, a!.right].map(Math.round)).toEqual([78, 100, 95, 100])
    expect([b!.from, b!.to, b!.left, b!.right].map(Math.round)).toEqual([100, 122, 100, 105])
    const middle = onScreen([100, 100, 100], 254)[1]!
    expect(middle.to - middle.from).toBeCloseTo(0)
  })
})
