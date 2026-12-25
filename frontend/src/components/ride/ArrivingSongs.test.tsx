import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ArrivingSongs } from './ArrivingSongs'

const at = (working: boolean) => (
  <ArrivingSongs working={working}>
    <p>list</p>
  </ArrivingSongs>
)
const box = () => screen.getByText('list').parentElement!

describe('ArrivingSongs', () => {
  it('shows the titles in turn only after a search the page watched', () => {
    const view = render(at(true))
    expect(box()).not.toHaveClass('songs-arrive')
    view.rerender(at(false))
    expect(box()).toHaveClass('songs-arrive')
  })

  it('leaves a list read on a plain visit alone', () => {
    render(at(false))
    expect(box()).not.toHaveClass('songs-arrive')
  })
})
