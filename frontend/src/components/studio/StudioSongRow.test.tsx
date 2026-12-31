import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { StudioSong } from '../../api/studioSongs'
import { StudioSongRow } from './StudioSongRow'

// #1688 (from #1690): the gap's words were only bold, with no icon.
const song = { position: 0, title: 'One', artist: 'Band', role: 'main', gap: true, cover: null, swap: null, swedebeat: null, canUndo: false, canAskAnother: false } as unknown as StudioSong

describe('a gap in a studio list', () => {
  it('has a warning icon beside its words', () => {
    render(<StudioSongRow song={song} disabled={false} onUndo={() => undefined} onAnother={() => undefined} />)
    const words = screen.getByText(/./, { selector: 'p.font-bold' })
    expect(words.querySelector('svg.lucide-triangle-alert')).toHaveAttribute('aria-hidden', 'true')
  })
})
