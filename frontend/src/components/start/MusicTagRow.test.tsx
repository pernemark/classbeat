import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MusicTagRow } from './MusicTagRow'
import { togglePlaylist, type MusicTags } from './musicTags'

// The attached-music row (#1655, #1656): how the open panel closes, and where the focus goes.
const HILLS = { id: 'p1', name: 'Hill climbs' }

function Row() {
  const [tags, setTags] = useState<MusicTags>({ kind: 'playlists', tags: [HILLS] })
  return (
    <MusicTagRow
      lead={<select aria-label="Sport"><option>Cycling</option></select>}
      offered={[HILLS]}
      tags={tags}
      noMusicOffered={false}
      onTogglePlaylist={(tag) => { setTags(togglePlaylist(tags, tag)) }}
      onToggleNone={() => undefined}
    />
  )
}
const add = () => screen.getByRole('button', { name: /^Add music/ })
const panel = () => screen.queryByRole('group', { name: 'Add music to your request' })

describe('the open Add music panel', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('closes with its own button, which has the focus again', () => {
    render(<Row />)
    fireEvent.click(add())
    screen.getByRole('searchbox').focus()
    fireEvent.click(add())
    expect(panel()).toBeNull()
    expect(add()).toHaveFocus()
  })

  it.each([
    ['a tag’s remove button', () => screen.getByRole('button', { name: 'Remove Hill climbs' })],
    ['the sport select', () => screen.getByRole('combobox', { name: 'Sport' })],
    ['its search box', () => screen.getByRole('searchbox')],
    ['its button', add],
  ])('closes with Escape pressed on %s, and only then takes the key', (_, from) => {
    const outer = vi.fn()
    render(<div onKeyDown={outer}><Row /></div>)
    fireEvent.click(add())
    from().focus()
    fireEvent.keyDown(from(), { key: 'Escape' })
    expect(panel()).toBeNull()
    expect(add()).toHaveFocus()
    expect(outer).not.toHaveBeenCalled()
    fireEvent.keyDown(add(), { key: 'Escape' })
    expect(outer).toHaveBeenCalledTimes(1)
  })

  it('is scrolled into view when it opens, once', () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')
    render(<Row />)
    expect(scroll).not.toHaveBeenCalled()
    fireEvent.click(add())
    expect(scroll.mock.contexts).toEqual([panel()])
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
  })
})

it('gives a tag’s remove button a 44 px target', () => {
  render(<Row />)
  expect(screen.getByRole('button', { name: 'Remove Hill climbs' })).toHaveClass('size-11')
})
