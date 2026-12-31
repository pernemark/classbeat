import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { DraftSegment } from '../../api/draftTypes'
import type { Song } from '../../api/songs'
import { SegmentList } from './SegmentList'

// ADR 0040 section 3 (#1303 stage C): the composer's song rows label a song whose timing is
// approximate, as the song list does; every other song has no mark.

const segment = (name: string, sec: number): DraftSegment => ({
  name, kind: 'main', intervals: [{ sec, zone: 2, rpm: [85, 95], standing: false, cue: '' }],
})
const song = (position: number, startSec: number, timing: Song['timing']): Song => ({
  position, title: `Song ${String(position)}`, artist: 'Band', role: 'main', bpm: 120, lengthSec: 240, startSec,
  isNew: false, cover: null, openSpotify: null, timing,
})

describe('the composer segment list', () => {
  it('marks only the approximate song', () => {
    render(
      <SegmentList
        segments={[segment('One', 240), segment('Two', 240)]}
        songs={[song(1, 0, null), song(2, 240, 'approximate')]}
        hasList
        attached={0}
        canSwap={false}
        swapping={false}
        onSwap={() => undefined}
      />,
    )
    const marks = screen.getAllByTestId('song-timing-approximate')
    expect(marks).toHaveLength(1)
    expect(marks[0]?.textContent).toBe('Timing approximate')
    expect(marks[0]?.parentElement?.textContent).toContain('Song 2')
  })

  it('marks an untimed song "No timing for this song" (#1577)', () => {
    render(
      <SegmentList
        segments={[segment('One', 240), segment('Two', 240)]}
        songs={[song(1, 0, 'untimed'), song(2, 240, 'approximate')]}
        hasList
        attached={0}
        canSwap={false}
        swapping={false}
        onSwap={() => undefined}
      />,
    )
    const marks = screen.getAllByTestId('song-untimed')
    expect(marks).toHaveLength(1)
    expect(marks[0]?.textContent).toBe('No timing for this song')
    expect(marks[0]?.parentElement?.textContent).toContain('Song 1')
    expect(screen.getAllByTestId('song-timing-approximate')).toHaveLength(1)
  })
})

// #1688: the composer's list showed no cues, so a cue cut in the ride's light could not be read.
describe('the cues of a part', () => {
  const list = (segments: DraftSegment[]) =>
    render(<SegmentList segments={segments} songs={null} hasList={false} attached={0} canSwap={false} swapping={false} onSwap={() => undefined} />)
  const interval = (sec: number, zone: number, cue: string) => ({ sec, zone, rpm: [85, 95] as [number, number], standing: false, cue })

  it('are behind "Cue", each with its time in the class and its zone', () => {
    list([segment('One', 90), { name: 'Two', kind: 'main', intervals: [interval(30, 3, 'Settle in'), interval(60, 6, '<b>Go</b>')] }])
    const cues = screen.getByRole('group')
    expect(cues).not.toHaveAttribute('open')
    expect(cues.querySelector('summary')).toHaveTextContent('Cue')
    expect([...cues.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['1:30 · Zone 3Settle in', '2:00 · Zone 6<b>Go</b>'])
  })

  it('are not offered for a part with none', () => {
    list([segment('One', 90)])
    expect(screen.queryByRole('group')).toBeNull()
  })
})
