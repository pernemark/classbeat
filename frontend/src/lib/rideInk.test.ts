import { describe, expect, it } from 'vitest'
import { NARROWEST_PX, WIDER_PX, rideShape } from './rideShape'

// What a sprint shows of its zone colour, for each kind of drawing at every width it is inked for and in
// both themes. In the dark the casing covers a px on each side of the ink; in the light it is clear.

const SPRINTS = [
  ['60 s in 60 min', 60, 60],
  ['30 s in 45 min', 30, 45],
  ['20 s in 79 min', 20, 79],
  ['10 s in 30 min', 10, 30],
] as const

/** The line of each kind (the small profiles are 2 px, the tall ones and the class chart 3). */
const KINDS = [
  ['chart', NARROWEST_PX.chart, 3],
  ['mini', NARROWEST_PX.mini, 2],
  ['mini, tall', NARROWEST_PX.mini, 3],
  ['editor', NARROWEST_PX.editor, 2],
  ['timeline', NARROWEST_PX.timeline, 2],
] as const

/** The first width, in px, at which each sprint keeps ink down its sides; null when none does. */
const INKED_FROM: Record<string, (number | null)[]> = {
  chart: [832, null, null, null],
  mini: [544, 832, null, null],
  'mini, tall': [832, null, null, null],
  editor: [544, 832, null, null],
  timeline: [544, 832, null, null],
}

describe.each(KINDS)('a sprint on the %s', (kind, narrowest, line) => {
  it.each(SPRINTS.map((s, i) => [...s, i] as const))('%s shows its colour', (_name, sec, minutes, i) => {
    const rest = (minutes * 60 - sec) / 2
    const shape = rideShape(
      [
        { length: rest, level: 0.3 },
        { length: sec, level: 0.9 },
        { length: rest, level: 0.3 },
      ],
      { width: 1000, base: 200, rise: 190, slant: 3, narrowest, line },
    )
    const widths = [narrowest, ...WIDER_PX]
    let inkedFrom: number | null = null
    widths.forEach((px, tier) => {
      const outline = shape.outlines.find((o) => o.from <= tier && tier < o.to)!
      // A side without ink is in `sides`; the sprint has two.
      const inked = outline.sides.length === 0
      const part = (sec / (minutes * 60)) * px
      for (const casing of [2, 0]) {
        const colour = inked ? part - (line + casing) : part
        if (inked) expect(colour, `${String(px)} px`).toBeGreaterThanOrEqual(Math.max(part / 2, 3))
        else expect(colour).toBe(part)
      }
      if (inked) inkedFrom ??= px
      else expect(inkedFrom, 'once inked, inked at every wider width').toBeNull()
    })
    expect(inkedFrom).toBe(INKED_FROM[kind]![i])
  })
})
