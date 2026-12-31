import { describe, expect, it } from 'vitest'
import { overlapTarget, type Bar, type Layout, type OverlapBar } from './spotifyTimelineModel'

// #1688: an overlap's button was 5 px wide on a phone.

const bar = (piece: number, widthPct: number): Bar => ({ piece, label: '', startMs: 0, endMs: 0, leftPct: 0, widthPct, row: 0 })
const overlap = (widthPct: number): OverlapBar => ({ outgoing: 0, incoming: 1, startMs: 0, endMs: 0, leftPct: 20, widthPct })
const layout = (...bars: Bar[]): Layout => ({ totalMs: 1, bars, overlaps: [] })

describe('the target of an overlap', () => {
  it('is 24 px, at most half of the shorter of its two songs, and keeps what is drawn in its middle', () => {
    const drawn = 'max(2%, min(24px, 6%))'
    const pad = `calc((${drawn} - 2%) / 2)`
    expect(overlapTarget(layout(bar(0, 30), bar(1, 12), bar(2, 1)), overlap(2))).toEqual({ width: drawn, paddingInline: pad, left: `calc(20% - ${pad})` })
  })

  it('is never narrower than the overlap itself, and a hairline overlap is drawn 0.8% wide', () => {
    expect(overlapTarget(layout(bar(0, 8), bar(1, 8)), overlap(6)).width).toBe('max(6%, min(24px, 6%))')
    expect(overlapTarget(layout(bar(0, 8), bar(1, 8)), overlap(0.1)).width).toBe('max(0.8%, min(24px, 4%))')
  })
})
