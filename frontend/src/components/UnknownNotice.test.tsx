import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

  describe('out of view', () => {
    const scroll = vi.fn()
    const had = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
    afterEach(() => {
      scroll.mockClear()
      if (had) Object.defineProperty(Element.prototype, 'scrollIntoView', had)
      else Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    })
    /** The notice comes while `field` holds the focus. */
    const comes = (field: string) => {
      Object.defineProperty(Element.prototype, 'scrollIntoView', { value: scroll, configurable: true, writable: true })
      const cards = (notice: boolean) => (
        <main>
          <section>
            <input aria-label="same card" />
            {notice ? <UnknownNotice>{['Not known.']}</UnknownNotice> : null}
          </section>
          <section>
            <input aria-label="another card" />
          </section>
        </main>
      )
      const { rerender } = render(cards(false))
      screen.getByLabelText(field).focus()
      rerender(cards(true))
      expect(screen.getByLabelText(field)).toHaveFocus()
    }

    it('is brought into view for a field of its card, at once and without taking the focus', () => {
      comes('same card')
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', behavior: 'instant' })
      expect(scroll.mock.contexts[0]).toBe(screen.getByTestId('unknown-outcome'))
    })

    it('does not move the page of someone typing in another card', () => {
      comes('another card')
      expect(scroll).not.toHaveBeenCalled()
    })
  })
})
