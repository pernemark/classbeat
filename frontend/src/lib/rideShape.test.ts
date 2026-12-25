import { describe, expect, it } from 'vitest'
import { takes } from './rideInk'
import { rideShape, type RideStep } from './rideShape'

// A plot of 100 units that is never narrower than 100 px, so that a unit is a px at the narrowest.
const BOX = { width: 100, base: 100, rise: 80, slant: 2, narrowest: 100, line: 2 }
const steps = (...of: [number, number, number?][]): RideStep[] => of.map(([length, level, zone]) => ({ length, level, zone }))
const first = (input: RideStep[], box = BOX) => rideShape(input, box).outlines[0]!

describe('what a part has room for down its sides', () => {
  it.each([
    [3, 10, 'all'],
    [3, 9.9, 'seams'],
    [2, 8, 'all'],
    [2, 7.9, 'seams'],
    [2, 4, 'seams'],
    [2, 3.9, 'none'],
    [3, 0.5, 'none'],
  ])('a %i px line, a part of %f px: %s', (line, px, room) => {
    expect(takes(px, line)).toBe(room)
  })
})

describe('rideShape', () => {
  it.each([
    ['one step', steps([10, 0.5]), [[0, 100, 60]]],
    ['two steps by their lengths', steps([30, 0.5], [70, 1]), [[0, 30, 60], [30, 100, 20]]],
    ['a level is kept inside the ride', steps([1, 2], [1, -1]), [[0, 50, 20], [50, 100, 100]]],
    ['nothing', steps(), []],
  ])('places each bar where it starts and ends: %s', (_name, input, bars) => {
    expect(rideShape(input, BOX).bars.map((b) => [b.x0, b.x1, b.top])).toEqual(bars)
  })

  // One rule: a length that is not a finite number above 0 is no step at all; a level that is not finite is 0.
  it.each([
    ['no length', 0],
    ['a negative length', -10],
    ['NaN', Number.NaN],
    ['no end', Number.POSITIVE_INFINITY],
  ])('leaves out a step of %s, from the total too, and keeps the others their own index', (_name, length) => {
    const shape = rideShape(steps([50, 0.5], [length, 1], [50, 0.25]), BOX)
    expect(shape.bars.map((b) => [b.step, b.x0, b.x1])).toEqual([[0, 0, 50], [2, 50, 100]])
    expect(JSON.stringify(shape)).not.toMatch(/NaN|Infinity/)
  })

  it('takes a level that is not a number for none', () => {
    const shape = rideShape(steps([10, Number.NaN]), BOX)
    expect(shape.bars[0]!.top).toBe(100)
    expect(shape.outlines[0]!.d).toBe('M0 100H100')
  })

  it('draws one path along the whole top, with a slanted shoulder across each boundary', () => {
    const shape = rideShape(steps([50, 0.25], [50, 1]), BOX)
    expect(shape.outlines).toEqual([
      { from: 0, to: 4, d: 'M0 80H48L50 50L52 20H100', pieces: [{ step: 0, d: 'M0 80H48L50 50' }, { step: 1, d: 'M50 50L52 20H100' }], sides: [], seams: '', edge: '', before: '' },
    ])
    expect(shape.bars.map((b) => b.d)).toEqual(['M0 100V80L0 80H48L50 50V100Z', 'M50 100V50L52 20H100L100 20V100Z'])
  })

  it('inks only the tops beside a part too short, and keeps its sides upright', () => {
    // 3 px of a 100 px plot: under 10 at every width up to 544, over it from 832 (25 px).
    const shape = rideShape(steps([48, 0.25], [3, 1], [49, 0.25]), BOX)
    const narrow = shape.outlines[0]!
    expect(narrow.d).toBe('M0 80H48M48 20H51M51 80H100')
    expect(narrow.sides).toEqual([
      { step: 1, d: 'M48 80V20' },
      { step: 1, d: 'M51 20V80' },
    ])
    // From 352 px the part is 10.6 px, which takes a 2 px line: the sides are inked again.
    expect(shape.outlines.map((o) => [o.from, o.to])).toEqual([[0, 1], [1, 4]])
    expect(shape.outlines[1]!.sides).toEqual([])
  })

  it('keeps the shoulders between the wide parts of a ride with a short one', () => {
    const shape = rideShape(steps([40, 0.25], [59, 0.5], [1, 1]), { ...BOX, narrowest: 100 })
    expect(shape.outlines[0]!.d).toBe('M0 80H38L40 70L42 60H99M99 20H100')
  })

  it('has one outline, for every width, where nothing changes with the width', () => {
    // 0.1 px at 100 px and under 1 px at 832: never inked.
    expect(rideShape(steps([500, 0.25], [1, 1], [499, 0.25]), BOX).outlines).toHaveLength(1)
    expect(first(steps([500, 0.25], [1, 1], [499, 0.25])).d).toBe('M0 80H50M50 20H50.1M50.1 80H100')
  })

  it('puts a seam between neighbours of one zone, from the ground to under the ink', () => {
    const shape = rideShape(steps([25, 0.5, 3], [25, 0.5, 3], [25, 1, 5], [25, 0.5, 3]), BOX)
    expect(shape.outlines.map((o) => o.seams)).toEqual(['M25 100V61'])
  })

  it('can stand beside a margin and reach past the last step', () => {
    const shape = rideShape(steps([50, 1]), { ...BOX, x: 10, total: 100 })
    expect(shape.bars[0]).toMatchObject({ x0: 10, x1: 60 })
    expect(shape.outlines[0]!.d).toBe('M10 20H60')
  })

  it('is empty without time', () => {
    expect(rideShape(steps([0, 1]), BOX)).toEqual({ bars: [], outlines: [] })
  })

  it('leaves the seam out at the widths where either neighbour is under 4 px', () => {
    // 1 % of 352 px is 3.5 px and of 544 px 5.4.
    const shape = rideShape(steps([50, 0.5, 3], [1, 0.5, 3], [49, 0.5, 5]), BOX)
    const seamsAt = (tier: number) => shape.outlines.find((o) => o.from <= tier && tier < o.to)!.seams
    expect([0, 1, 2, 3].map(seamsAt)).toEqual(['', '', 'M50 100V61', 'M50 100V61'])
  })

  it('counts the widths of the container, not of the drawing, where the drawing is less than all of it', () => {
    // Half of 352 px: a part of 5 % is 8.8 px there, not 17.6, so a 3 px line has no room until 544.
    const input = steps([50, 0.25], [5, 1], [45, 0.25])
    const inkedFrom = (view?: number) => rideShape(input, { ...BOX, line: 3, view }).outlines.find((o) => o.sides.length === 0)!.from
    expect(inkedFrom()).toBe(1)
    expect(inkedFrom(200)).toBe(2)
  })

  it('edges the chosen step all round where it has room, else along its top and foot only', () => {
    const edges = (chosen: number | null) => rideShape(steps([48, 0.25], [3, 1], [49, 0.25]), { ...BOX, chosen }).outlines.map((o) => o.edge)
    expect(edges(null).join('')).toBe('')
    expect(edges(1)[0]).toBe('M48 20H51M48 100H51')
    expect(edges(1).at(-1)).toBe(rideShape(steps([48, 0.25], [3, 1], [49, 0.25]), BOX).bars[1]!.d)
    // Its long neighbour has none beside it either, so that the short one stays clear.
    expect(edges(0)[0]).toMatch(/^M0 100V80L0 80H4[78][.\d]*M0 100H48$/)
  })
})

describe('the outline in pieces', () => {
  const box = { width: 100, base: 50, rise: 40, slant: 2 }

  /** The pieces as one line: a piece that starts where the one before ended needs no move of its own. */
  const joined = (pieces: { d: string }[]): string =>
    pieces.reduce((line, { d }) => {
      const start = /^M([^LH]+)/.exec(d)![1]!
      return line.endsWith(`L${start}`) ? line + d.slice(1 + start.length) : line + d
    }, '')

  it('draws, piece by piece, the same line as the whole outline', () => {
    const [only] = rideShape([{ length: 1, level: 0.2 }, { length: 1, level: 0.8 }, { length: 1, level: 0.4 }], box).outlines
    expect(only!.pieces.map((piece) => piece.step)).toEqual([0, 1, 2])
    expect(only!.pieces.every((piece) => /L/.test(piece.d))).toBe(true)
    expect(joined(only!.pieces)).toBe(only!.d)
  })

  it('follows the rule for short parts at every width, and names the steps it was given', () => {
    const steps = [{ length: 20, level: 0.2 }, { length: 0, level: 1 }, { length: 1, level: 0.9 }, { length: 20, level: 0.3 }, { length: 9, level: 0.6 }]
    const { outlines } = rideShape(steps, box)
    expect(outlines.length).toBeGreaterThan(1)
    for (const outline of outlines) {
      expect(joined(outline.pieces)).toBe(outline.d)
      expect(outline.pieces.map((piece) => piece.step)).toEqual([0, 2, 3, 4])
    }
  })
})

describe('the ride before the last change', () => {
  const NOW = steps([40, 1], [6, 0.5], [54, 1])
  const before = (earlier: RideStep[], now = NOW) => rideShape(now, { ...BOX, before: earlier }).outlines[0]!.before

  it('is one dotted top with its sides where the part under them has room', () => {
    // 20 stands inside the first part, 40 px wide.
    expect(before(steps([20, 0.5], [80, 1]))).toBe('M0 60H20V20H100')
  })

  it('leaves out a side inside a part that would lose its colour, and keeps the tops', () => {
    // 43 stands inside the second part, 6 px wide.
    expect(before(steps([43, 0.5], [57, 1]))).toBe('M0 60H43M43 20H100')
  })

  it('counts every side inside one part together', () => {
    // 40 px: 4 for its own ink and 4 for each side leave half of it for four of them, not for five.
    const comb = (count: number) => before(steps(...Array.from({ length: count + 1 }, (_, i): [number, number] => [i < count ? 5 : 100 - 5 * count, i % 2 ? 1 : 0.5])))
    expect(comb(4).match(/M/g)).toHaveLength(1)
    expect(comb(5).match(/M/g)).toHaveLength(6)
  })

  it('goes under this ride’s own side where the two stand together, and not where that has none', () => {
    expect(before(steps([40, 0.5], [60, 1]), steps([40, 1], [60, 0.5]))).toBe('M0 60H40V20H100')
    expect(before(steps([40, 0.5], [60, 1]))).toBe('M0 60H40M40 20H100') // beside the part of 6 px
  })

  it('ends at the ride’s own end, and is not there without one', () => {
    expect(before(steps([80, 0.5], [80, 1]))).toBe('M0 60H80M80 20H100'.replace('M80 20', 'V20'))
    expect(before([])).toBe('')
  })
})
