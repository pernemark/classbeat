import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { describe, expect, it } from 'vitest'
import type { EditorBlock } from '../../lib/editor/blocks'
import type { RidePart } from '../../lib/rideTimeline'
import { GhostProfile as ChartGhost } from '../classes/GhostProfile'
import { MiniProfile } from '../classes/MiniProfile'
import { RideTimeline } from '../classes/RideTimeline'
import { EditorTimeline } from '../editor/EditorTimeline'
import { GhostProfile as JobGhost } from '../jobs/GhostProfile'
import { SketchBars } from '../newclass/SketchBars'

// How each drawing of a ride uses the one drawing (#1658): its line, whether it is dashed, its seams,
// and the container its outline is inked by. The class chart has its own test (ProfileChart.test.tsx).

const PROFILE: [number, number][] = [[2, 1740], [6, 60], [2, 1800]]

const block = (index: number, startMs: number, endMs: number, zone: number): EditorBlock => ({
  index, segment: 0, interval: index, segmentName: 'Ride', segmentKind: 'main', sec: (endMs - startMs) / 1000, startMs, endMs, zone, game: null, ftpTest: false,
} as unknown as EditorBlock)
const BLOCKS = [block(0, 0, 600_000, 1), block(1, 600_000, 1_200_000, 1), block(2, 1_200_000, 1_260_000, 6)]

const noop = () => undefined
const editor = (selected: number | null) => (
  <EditorTimeline
    blocks={BLOCKS} totalMs={1_260_000} marks={BLOCKS.map(() => ({ lock: null, overrides: {}, anchors: {} }))} clips={[]} selected={selected}
    onSelect={noop} onDrag={noop} cursorMs={null} onAudition={noop} focusPiece={null} onFocusPiece={noop} disabled={false}
  />
)

const part = (id: string, minutes: number, added = false): RidePart => ({ id, title: id, quote: null, added, minutes, level: 50, zone: 3 })

const DRAWINGS: [string, ReactElement, { line: string; dashed: boolean; seams: boolean; container: boolean }][] = [
  ['a small profile', <MiniProfile profile={PROFILE} />, { line: '2', dashed: false, seams: false, container: true }],
  ['the landing page’s tall profile', <MiniProfile profile={PROFILE} tall />, { line: '3', dashed: false, seams: false, container: true }],
  ['the sketch', <SketchBars profile={[[1, 600], [3, 600]]} />, { line: '2', dashed: true, seams: false, container: false }],
  ['the placeholder of a class being made', <JobGhost />, { line: '2', dashed: true, seams: false, container: false }],
  ['the placeholder of a draft card', <ChartGhost />, { line: '2', dashed: true, seams: false, container: false }],
  ['the reading’s timeline, as asked for', <RideTimeline parts={[part('a', 10), part('b', 20)]} />, { line: '2', dashed: false, seams: false, container: true }],
  ['the reading’s timeline, what classbeat added', <RideTimeline parts={[part('a', 10, true), part('b', 20, true)]} />, { line: '2', dashed: true, seams: false, container: true }],
  ['the editor’s timeline', editor(null), { line: '2', dashed: false, seams: true, container: true }],
]

describe('each drawing of a ride', () => {
  it.each(DRAWINGS)('%s', (_name, element, want) => {
    const { container } = render(element)
    const outlines = [...container.querySelectorAll('.ride-outline')]
    expect(outlines.length).toBeGreaterThan(0)
    for (const outline of outlines) {
      expect(outline).toHaveAttribute('stroke-width', want.line)
      expect(outline.hasAttribute('stroke-dasharray')).toBe(want.dashed)
    }
    expect(container.querySelector('.ride-seam') !== null).toBe(want.seams)
    expect(outlines[0]!.closest('[class~="@container"]') !== null).toBe(want.container)
  })

  it('tells the chosen block of the editor by a dot as well as its edge', () => {
    const { container, rerender } = render(editor(null))
    expect(container.querySelector('[data-testid="block-chosen"]')).toBeNull()
    rerender(editor(2))
    expect(container.querySelector('[data-testid="block-chosen"]')).not.toBeNull()
    expect(container.querySelector('[data-block="2"]')).toHaveClass('stroke-ride-ink')
  })
})
