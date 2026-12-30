import { fireEvent, render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { describe, expect, it } from 'vitest'
import type { DraftSegment } from '../../api/draftTypes'
import type { EditorBlock } from '../../lib/editor/blocks'
import { heightShare } from '../../lib/profile'
import { NARROWEST_PX, WIDER_PX } from '../../lib/rideShape'
import { MiniProfile } from '../classes/MiniProfile'
import { ProfileChart } from '../classes/ProfileChart'
import { RideTimeline } from '../classes/RideTimeline'
import { EditorTimeline } from '../editor/EditorTimeline'
import { SketchBars } from '../newclass/SketchBars'
import { StartRide } from '../start/StartRide'

// The rule of #1658, measured on what is really drawn: after every path that lies over a part, at least
// half of its width and no less than 3 px shows its colour, and a part under 3 px keeps all of it. The
// paths of each drawing are laid over each other in the order of the page, at each width. Only the cap
// on a part's own top (and the px at its foot) is left out of the count.

type Part = [zone: number, sec: number]

/** Random numbers that are the same on every run. */
function seeded(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 48271) % 2147483647
    return state / 2147483647
  }
}

function randomClass(seed: number): Part[] {
  const next = seeded(seed)
  const parts: Part[] = []
  for (let group = 0; group < 4; group++) {
    parts.push([1 + Math.floor(next() * 7), 120 + Math.floor(next() * 900)])
    // Short neighbours, 10 to 60 s, of one zone or of any.
    const sec = 10 * (1 + Math.floor(next() * 6))
    const zone = 1 + Math.floor(next() * 7)
    const oneZone = next() < 0.5
    for (let i = 0; i < 6; i++) parts.push([oneZone ? zone : 1 + Math.floor(next() * 7), sec])
  }
  return parts
}

const noop = () => undefined
const NO_EDIT = { written: null, chose: noop, correct: noop, undo: null, failed: false }
const segments = (parts: Part[]): DraftSegment[] => [
  { name: 'S', kind: 'main', intervals: parts.map(([zone, sec]) => ({ sec, zone, rpm: 'beat' as const, standing: false, cue: '' })) },
]

function editor(parts: Part[], chosen: number | null): ReactElement {
  let at = 0
  const blocks = parts.map(([zone, sec], index) => {
    const startMs = at * 1000
    at += sec
    return { index, segment: 0, interval: index, segmentName: 'S', segmentKind: 'main', sec, startMs, endMs: at * 1000, zone, game: null, ftpTest: false } as unknown as EditorBlock
  })
  return (
    <EditorTimeline
      blocks={blocks} totalMs={at * 1000} marks={blocks.map(() => ({ lock: null, overrides: {}, anchors: {} }))} clips={[]} selected={chosen}
      onSelect={noop} onDrag={noop} cursorMs={null} onAudition={noop} focusPiece={null} onFocusPiece={noop} disabled={false}
    />
  )
}

interface Kind {
  name: string
  element: (parts: Part[], chosen: number | null) => ReactElement
  narrowest: number
  /** Px to a unit upwards at a plot of `plot` px, and the units across the plot and the container. */
  down: (plot: number) => number
  across: number
  view: number
  chooses?: boolean
}

const KINDS: Kind[] = [
  { name: 'class chart', element: (parts) => <ProfileChart segments={segments(parts)} title="S" songs={null} tall />, narrowest: NARROWEST_PX.chart, down: () => 1, across: 1000, view: 1000, chooses: true },
  { name: 'editor', element: editor, narrowest: NARROWEST_PX.editor, down: (plot) => plot / 704, across: 704, view: 720, chooses: true },
  { name: 'small profile', element: (parts) => <MiniProfile profile={parts} />, narrowest: NARROWEST_PX.mini, down: () => 1, across: 200, view: 200 },
  { name: 'tall profile', element: (parts) => <MiniProfile profile={parts} tall />, narrowest: NARROWEST_PX.mini, down: () => 160 / 56, across: 200, view: 200 },
  {
    name: 'reading timeline',
    element: (parts) => <RideTimeline parts={parts.map(([zone, sec], i) => ({ id: String(i), title: 'P', quote: null, added: false, minutes: sec / 60, level: heightShare(zone) * 100, zone: Math.min(zone, 5) as 1 }))} />,
    narrowest: NARROWEST_PX.timeline, down: () => 1, across: 1000, view: 1000,
  },
  {
    name: 'start page',
    element: (parts) => (
      <StartRide sketch={{ words: 'x', read: [], assumed: [], music: undefined, ride: { profile: parts, minutes: 45, sport: 'cycling', over: null } }} edit={NO_EDIT} maxMinutes={null} />
    ),
    narrowest: NARROWEST_PX.mini, down: () => 2, across: 200, view: 200,
  },
  { name: 'sketch', element: (parts) => <SketchBars profile={parts.map(([zone, sec]) => [Math.min(zone, 4), sec])} />, narrowest: NARROWEST_PX.mini, down: () => 1, across: 200, view: 200 },
]

type Point = [x: number, y: number]
type Span = [from: number, to: number]

/** The lines of a path (M, L, H, V and Z), in px. */
function lines(d: string, sx: number, sy: number): [Point, Point][] {
  const out: [Point, Point][] = []
  let here: Point = [0, 0]
  let start: Point = here
  for (const [, letter, rest] of d.matchAll(/([MLHVZ])([^MLHVZ]*)/g)) {
    const v = (rest ?? '').trim().split(/\s+/).map(Number)
    const next: Point =
      letter === 'Z' ? start : letter === 'H' ? [v[0]! * sx, here[1]] : letter === 'V' ? [here[0], v[0]! * sy] : [v[0]! * sx, v[1]! * sy]
    if (letter === 'M') start = next
    else out.push([here, next])
    here = next
  }
  return out
}

/** Where a filled path covers the row `y`. */
function filled(path: [Point, Point][], y: number): Span[] {
  const xs = path.filter(([a, b]) => a[1] > y !== b[1] > y).map(([a, b]) => a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
  xs.sort((a, b) => a - b)
  return xs.flatMap((x, i): Span[] => (i % 2 === 0 && xs[i + 1] !== undefined ? [[x, xs[i + 1]!]] : []))
}

/** Where a stroke `width` px wide covers the row `y`. */
function stroked(path: [Point, Point][], width: number, y: number): Span[] {
  const half = width / 2
  return path.flatMap(([a, b]): Span[] => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const length = Math.hypot(dx, dy)
    if (length === 0) return []
    // The rectangle round the line; its joins and ends add nothing beside it.
    const [nx, ny] = [(-dy / length) * half, (dx / length) * half]
    const corners: Point[] = [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]]
    return filled(corners.map((c, i) => [c, corners[(i + 1) % 4]!]), y)
  })
}

function without(spans: Span[], covers: Span[]): Span[] {
  return covers.reduce(
    (left, [from, to]) => left.flatMap(([a, b]): Span[] => (to <= a || from >= b ? [[a, b]] : ([[a, from], [to, b]] as Span[]).filter(([p, q]) => q > p))),
    spans,
  )
}

/** The levels at which a group of `RideDrawing` shows: its classes name the container widths. */
function showsAt(group: Element, tier: number): boolean {
  const names = group.getAttribute('class') ?? ''
  const level = (rem: string | undefined) => WIDER_PX.indexOf((Number(rem) * 16) as 352) + 1
  const from = /hidden @min-\[(\d+)rem\]:inline/.exec(names)
  const to = /@min-\[(\d+)rem\]:hidden/.exec(names)
  return (from === null || tier >= level(from[1])) && (to === null || tier < level(to[1]))
}

/** The least px of its own colour each part shows in any row, by its width in px. */
function colours(container: HTMLElement, kind: Kind, tier: number): { step: number; px: number; left: number }[] {
  const plot = tier === 0 ? kind.narrowest : (WIDER_PX[tier - 1]! * kind.across) / kind.view
  const [sx, sy] = [plot / kind.across, kind.down(plot)]
  const drawn = [...container.querySelectorAll('.ride-drawing path')]
    .filter((p) => p.parentElement!.classList.contains('ride-drawing') || showsAt(p.parentElement!, tier))
    .map((p) => {
      const bar = p.classList.contains('ride-bar')
      // A bar has no line of its own: that would be one the rule does not see.
      if (bar) expect(p.getAttribute('class')).not.toMatch(/stroke/)
      return { bar, d: lines(p.getAttribute('d')!, sx, sy), width: Number(p.getAttribute('stroke-width')) }
    })
  let step = -1
  return drawn.flatMap((part, order) => {
    if (!part.bar) return []
    step++
    const ys = part.d.flatMap(([a, b]) => [a[1], b[1]])
    const foot = Math.max(...ys)
    const tops = part.d.filter(([a, b]) => a[1] === b[1] && a[1] < foot).map(([a]) => a[1])
    const top = Math.max(...tops, 0)
    const rows: number[] = []
    for (let y = top + 2.6; y < foot - 1.6; y += Math.max(1, (foot - top) / 25)) rows.push(y)
    if (rows.length === 0) return []
    const px = Math.max(...part.d.map(([a]) => a[0])) - Math.min(...part.d.map(([a]) => a[0]))
    const left = Math.min(
      ...rows.map((y) =>
        without(
          filled(part.d, y),
          drawn.slice(order + 1).flatMap((over) => (over.bar ? filled(over.d, y) : stroked(over.d, over.width, y))),
        ).reduce((sum, [a, b]) => sum + b - a, 0),
      ),
    )
    return [{ step, px, left }]
  })
}

/** Coordinates are written with two decimals, so a width can be off by a few hundredths of a unit. */
const ROUNDING_PX = 0.06

describe.each(KINDS)('the colour left on each part: $name', (kind) => {
  const seeds = Array.from({ length: 8 }, (_, i) => i + 1)
  it.each(kind.chooses === true ? seeds.flatMap((s) => [[s, null], [s, 1 + s], [s, 0]] as const) : seeds.map((s) => [s, null] as const))('class %i, chosen part %s', (seed, chosen) => {
    const { container } = render(kind.element(randomClass(seed), chosen))
    if (chosen !== null && kind.name === 'class chart') fireEvent.click(container.querySelectorAll('[data-bar]')[chosen]!)
    if (chosen !== null) expect(container.querySelector('.ride-edge')).not.toBeNull()
    const found = [0, 1, 2, 3].flatMap((tier) => colours(container, kind, tier).map((part) => ({ tier, ...part })))
    expect(found.length).toBeGreaterThan(50)
    const least = (px: number) => (px < 3 ? px : Math.max(px / 2, 3))
    expect(found.filter(({ px, left }) => left < least(px) - ROUNDING_PX * (px / 100 + 1))).toEqual([])
  })
})
