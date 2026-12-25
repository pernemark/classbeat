import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { DraftSegment } from '../../api/jobs'
import type { Song } from '../../api/songs'
import { heightShare } from '../../lib/profile'
import { MARK_ROOM, RIDE_PX, TALL_RIDE_PX, chartShape } from './plotHeight_calc'
import { ProfileChart } from './ProfileChart'
import { ZoneTime } from './ZoneTime'
import { flatten, type Bar } from '../../lib/profile'

const SEGMENTS: DraftSegment[] = [
  {
    name: 'Warm up',
    kind: 'warmup',
    intervals: [{ sec: 300, zone: 2, rpm: [80, 90], standing: false, cue: 'Easy now' }],
  },
  {
    name: 'Work',
    kind: 'main',
    intervals: [
      { sec: 600, zone: 6, rpm: [60, 70], standing: true, cue: 'Push' },
      { sec: 300, zone: 7, rpm: 'beat', standing: false, cue: '' },
    ],
  },
]

const SONGS: Song[] = [
  { position: 1, title: 'First', artist: 'A', role: 'warmup', bpm: 120, lengthSec: 600, startSec: 0, isNew: false, cover: null, openSpotify: null },
  { position: 2, title: 'Second', artist: 'B', role: 'main', bpm: 140, lengthSec: 600, startSec: 590.46, isNew: false, cover: null, openSpotify: null },
]

function bars(container: HTMLElement) {
  return Array.from(container.querySelectorAll('[data-bar]'))
}

describe('the class profile', () => {
  it('draws a flat bar per interval in its zone colour, and one outline along the top', () => {
    const { container } = render(<ProfileChart segments={SEGMENTS} title="Hills" songs={null} />)
    const all = bars(container)
    expect(all).toHaveLength(3)
    expect(all.map((b) => b.getAttribute('data-zone'))).toEqual(['2', '6', '7'])
    expect(all.map((b) => b.getAttribute('class'))).toEqual(['ride-bar fill-zone-2', 'ride-bar fill-zone-6', 'ride-bar fill-zone-7'])
    expect(container.querySelectorAll('.ride-outline')).toHaveLength(1)
    expect(container.querySelector('linearGradient')).toBeNull()
  })

  it('marks the chosen bar with its outline and a dot under it, not by colour alone', () => {
    const { container } = render(<ProfileChart segments={SEGMENTS} title="Hills" songs={null} />)
    expect(screen.queryByTestId('profile-chosen')).toBeNull()
    fireEvent.click(bars(container)[1]!)
    expect(container.querySelector('.ride-edge')?.getAttribute('d')).toBe(bars(container)[1]?.getAttribute('d'))
    expect(screen.getByTestId('profile-chosen')).toHaveAttribute('cx', '50%')
  })

  it('puts a flame above zone 6 and a bolt above zone 7 only', () => {
    render(<ProfileChart segments={SEGMENTS} title="Hills" songs={null} />)
    expect(screen.getAllByTestId('marker-flame')).toHaveLength(1)
    expect(screen.getAllByTestId('marker-bolt')).toHaveLength(1)
  })

  it('names every marked interval for a screen reader, also one with no room for its marker', () => {
    const interval = (sec: number, zone: number) => ({ sec, zone, rpm: 'beat' as const, standing: false, cue: '' })
    const intervals = Array.from({ length: 100 }, () => [interval(10, 6), interval(10, 2)]).flat()
    render(<ProfileChart segments={[{ name: 'Sprints', kind: 'main', intervals }]} title="Sprints" songs={null} />)
    expect(screen.getAllByTestId('marker-flame').length).toBeLessThan(100)
    const named = screen.getByTestId('marker-list').querySelectorAll('li')
    expect(named).toHaveLength(100)
    expect(named[0]).toHaveTextContent('Zone 6 Anaerobic, 0:00 to 0:10')
  })

  it('has no markers without zone 6 or 7', () => {
    render(
      <ProfileChart
        segments={[{ name: 'Easy', kind: 'main', intervals: [{ sec: 600, zone: 3, rpm: 'beat', standing: false, cue: '' }] }]}
        title="Easy"
        songs={null}
      />,
    )
    expect(screen.queryByTestId('marker-flame')).toBeNull()
    expect(screen.queryByTestId('marker-bolt')).toBeNull()
  })

  it('is an image with a summary and has a time axis every 5 minutes', () => {
    render(<ProfileChart segments={SEGMENTS} title="Hills" songs={null} />)
    expect(screen.getByRole('img', { name: /Effort over time for Hills: 2 segments, 20:00 in total. The hardest zone is 7/ })).toBeInTheDocument()
    expect(screen.getByText('5 min')).toBeInTheDocument()
    expect(screen.getByText('15 min')).toBeInTheDocument()
    expect(screen.queryByText('20 min')).toBeNull()
  })

  it('selects an interval with the arrow keys and shows it in the detail bar', () => {
    render(<ProfileChart segments={SEGMENTS} title="Hills" songs={null} />)
    const detail = screen.getByTestId('profile-detail')
    expect(detail).toHaveTextContent('Select a bar')
    const chart = screen.getByTestId('profile')
    chart.focus()
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    expect(detail).toHaveTextContent('Zone 2 Endurance')
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    expect(detail).toHaveTextContent('Zone 6 Anaerobic, 5:00 to 15:00, 60 to 70 rpm, standing: Push')
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    expect(detail).toHaveTextContent('Zone 7 Neuromuscular, 15:00 to 20:00, on the beat, seated')
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    expect(detail).toHaveTextContent('Zone 7 Neuromuscular')
    fireEvent.keyDown(chart, { key: 'Home' })
    expect(detail).toHaveTextContent('Zone 2 Endurance')
    fireEvent.keyDown(chart, { key: 'Escape' })
    expect(detail).toHaveTextContent('Select a bar')
  })

  it.each(['altKey', 'ctrlKey', 'metaKey'])('leaves an arrow with %s to the browser', (modifier) => {
    render(<ProfileChart segments={SEGMENTS} title="Hills" songs={null} />)
    expect(fireEvent.keyDown(screen.getByTestId('profile'), { key: 'ArrowRight', [modifier]: true })).toBe(true)
    expect(screen.getByTestId('profile-detail')).toHaveTextContent('Select a bar')
  })

  it('selects a bar on hover and on tap', () => {
    const { container } = render(<ProfileChart segments={SEGMENTS} title="Hills" songs={null} />)
    fireEvent.mouseEnter(bars(container)[1]!)
    expect(screen.getByTestId('profile-detail')).toHaveTextContent('Zone 6 Anaerobic')
    fireEvent.click(bars(container)[2]!)
    expect(screen.getByTestId('profile-detail')).toHaveTextContent('Zone 7 Neuromuscular')
  })

  it('hides the song strip without songs and shows the songs when there are some', () => {
    const { rerender } = render(<ProfileChart segments={SEGMENTS} title="Hills" songs={null} />)
    expect(screen.queryByTestId('song-strip')).toBeNull()
    rerender(<ProfileChart segments={SEGMENTS} title="Hills" songs={[]} />)
    expect(screen.queryByTestId('song-strip')).toBeNull()
    rerender(<ProfileChart segments={SEGMENTS} title="Hills" songs={SONGS} />)
    expect(screen.getByTestId('song-strip')).toBeInTheDocument()
    expect(screen.getByText('First')).toBeInTheDocument()
  })

  it('places each song block where the song starts in the class', () => {
    // 1200 s class; the second song starts at 590.46 s (a 9.54 s crossfade) and the first block runs to it.
    render(<ProfileChart segments={SEGMENTS} title="Hills" songs={SONGS} />)
    const [first, second] = screen.getByTestId('song-strip').querySelectorAll('li')
    expect(first?.style.left).toBe('0%')
    expect(parseFloat(first?.style.width ?? '')).toBeCloseTo((590.46 / 1200) * 100, 5)
    expect(parseFloat(second?.style.left ?? '')).toBeCloseTo((590.46 / 1200) * 100, 5)
    expect(parseFloat(second?.style.width ?? '')).toBeCloseTo((600 / 1200) * 100, 5) // to its own end
  })

  it('labels the seven zones Z1 to Z7 beside the grid, Z1 lowest, at 11 px', () => {
    const { container } = render(<ProfileChart segments={SEGMENTS} title="Hills" songs={null} />)
    const labels = [...container.querySelectorAll('svg text')].filter((t) => /^Z[1-7]$/.test(t.textContent ?? ''))
    expect(labels.map((t) => t.textContent)).toEqual(['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6', 'Z7'])
    const ys = labels.map((t) => Number(t.getAttribute('y')))
    expect([...ys].sort((a, b) => b - a)).toEqual(ys)
    expect(new Set(ys).size).toBe(7)
    const grid = [...container.querySelectorAll('.profile-plot line')].filter((l) => l.getAttribute('y1') === l.getAttribute('y2'))
    for (const label of labels) {
      expect(grid.some((l) => Number(l.getAttribute('y1')) === Number(label.getAttribute('y')) - 4)).toBe(true)
    }
  })

  it('is not scaled, so its text is its own size, and none of it is under 11 px', () => {
    const { container } = render(<ProfileChart segments={SEGMENTS} title="Hills" songs={null} />)
    expect(container.querySelector('svg.profile-plot')).not.toHaveAttribute('viewBox')
    const sizes = [...container.querySelectorAll('svg text')].map((t) => Number(t.getAttribute('font-size')))
    expect(sizes.length).toBeGreaterThan(0)
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(11)
  })

  it('lists the time in each of the seven zones', () => {
    render(<ZoneTime bars={flatten(SEGMENTS)} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(7)
    expect(screen.getByText('Z6 Anaerobic').closest('li')).toHaveTextContent('10:00')
    expect(screen.getByText('Z1 Recovery').closest('li')).toHaveTextContent('0:00')
  })
})

// Issue #1656: the class pages draw a taller plot (the hardest zone's line at least 200 px up) and leave
// no empty room over it.
describe('the plot of a class page', () => {
  const ride = (tall: boolean) => {
    const { container, unmount } = render(<ProfileChart segments={SEGMENTS} title="Hills" songs={null} tall={tall} />)
    const lines = [...container.querySelectorAll('.profile-plot line')].filter((l) => l.getAttribute('x2') === '100%').map((l) => Number(l.getAttribute('y1')))
    unmount()
    return Math.max(...lines) - Math.min(...lines)
  }

  it('has its Z7 line at least 200 px over the time axis on a class page, at every width', () => {
    expect(ride(true)).toBeCloseTo(TALL_RIDE_PX, 5)
    expect(TALL_RIDE_PX).toBeGreaterThanOrEqual(200)
    expect(ride(false)).toBeCloseTo(RIDE_PX, 5)
  })

  const bar = (zone: number, game?: string) => ({ zone, game }) as unknown as Bar
  it.each<[string, Bar[], number, number]>([
    ['no marker', [bar(4)], 7, 0],
    ['a flame on the hardest line', [bar(6)], 6, MARK_ROOM],
    ['a flame with room for it under the Z7 line', [bar(6)], 7, 0],
    ['a bolt', [bar(7)], 7, MARK_ROOM],
    ['a game marker on a bolt', [bar(7, 'race')], 7, 2 * MARK_ROOM],
    ['a game marker far below the line', [bar(2, 'race')], 7, 0],
    ['a running class at its hardest zone', [bar(5)], 5, 0],
  ])('has room over the hardest line only for %s', (_, bars, top, room) => {
    const { axisY, plotH } = chartShape(bars, top, RIDE_PX)
    expect(plotH * heightShare(top)).toBeCloseTo(RIDE_PX, 5)
    expect(axisY - RIDE_PX - 6).toBeCloseTo(room, 5)
  })
})

describe('the outline of the class chart', () => {
  const draw = (sec: number) => {
    const interval = (length: number, zone: number) => ({ sec: length, zone, rpm: 'beat' as const, standing: false, cue: '' })
    const { container } = render(
      <ProfileChart segments={[{ name: 'S', kind: 'main', intervals: [interval(1800 - sec, 2), interval(sec, 6), interval(1800, 2)] }]} title="S" songs={null} />,
    )
    return [...container.querySelectorAll('.ride-outline')]
  }

  it('is 3 px on a casing of 5, at every width', () => {
    const outlines = draw(60)
    expect(outlines.length).toBeGreaterThan(1)
    for (const outline of outlines) {
      expect(outline).toHaveAttribute('stroke-width', '3')
      expect(outline.previousElementSibling).toHaveClass('ride-casing')
      expect(outline.previousElementSibling).toHaveAttribute('stroke-width', '5')
    }
  })

  it('has the sides of a 1 min sprint in 60 minutes bare on a phone and inked where the plot has room', () => {
    const [phone, wide] = draw(60)
    expect(phone?.parentElement).toHaveClass('@min-[52rem]:hidden')
    expect(wide?.parentElement).toHaveClass('@min-[52rem]:inline')
    expect(phone?.getAttribute('d')?.match(/M/g)).toHaveLength(3)
    expect(wide?.getAttribute('d')?.match(/M/g)).toHaveLength(1)
  })

  it('leaves out an interval with no finite length above 0, and never writes NaN', () => {
    const interval = (sec: number, zone: number) => ({ sec, zone, rpm: 'beat' as const, standing: false, cue: '' })
    const intervals = [interval(600, 2), interval(Number.NaN, 6), interval(-300, 7), interval(600, Number.NaN)]
    const { container } = render(<ProfileChart segments={[{ name: 'S', kind: 'main', intervals }]} title="S" songs={null} />)
    expect([...container.querySelectorAll('.ride-bar')].map((b) => [b.getAttribute('data-x0'), b.getAttribute('data-x1')])).toEqual([['0', '500'], ['500', '1000']])
    fireEvent.click(container.querySelectorAll('[data-bar]')[1]!)
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/)
  })

  it('seams two intervals of one zone', () => {
    const interval = { sec: 600, zone: 3, rpm: 'beat' as const, standing: false, cue: '' }
    const { container } = render(<ProfileChart segments={[{ name: 'S', kind: 'main', intervals: [interval, interval] }]} title="S" songs={null} />)
    expect(container.querySelector('.ride-seam')?.getAttribute('d')?.match(/M/g)).toHaveLength(1)
  })
})
