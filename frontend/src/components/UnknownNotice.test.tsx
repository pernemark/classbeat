import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { UnknownNotice } from './UnknownNotice'

const page = (text: string, off = false) => (
  <>
    <input aria-label="field" />
    <button disabled={off}>send</button>
    <UnknownNotice>{[text, 'Then this.']}</UnknownNotice>
  </>
)

describe('what a form says about a write with no answer', () => {
  it('is one alert with every sentence in it', () => {
    render(page('Not known.'))
    expect(screen.getByRole('alert')).toHaveTextContent('Not known.Then this.')
  })

  it('is said politely while the page is still finding out', () => {
    render(<UnknownNotice checking>{['Looking.']}</UnknownNotice>)
    expect(screen.getByRole('status')).toHaveTextContent('Looking.')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('takes the focus where nothing holds it, never from someone typing', () => {
    const { rerender } = render(page('Not known.', true))
    expect(screen.getByTestId('unknown-outcome')).toHaveFocus()
    screen.getByLabelText('field').focus()
    rerender(page('Still not known.', true))
    expect(screen.getByLabelText('field')).toHaveFocus()
  })

  it('is announced again when the text changes', () => {
    const { rerender } = render(page('Not known.'))
    const first = screen.getByRole('alert')
    rerender(page('Still not known.'))
    expect(screen.getByRole('alert')).not.toBe(first)
  })
})
