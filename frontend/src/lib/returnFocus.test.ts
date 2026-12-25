import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { returnFocus } from './returnFocus'

// Where the focus goes when a prompt has closed (#1696): the button that asked, once it is on again.

let button: HTMLButtonElement
let main: HTMLElement
let other: HTMLInputElement

beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = '<main id="main-content" tabindex="-1"><button disabled>Ask</button><input /></main>'
  main = document.querySelector('main') as HTMLElement
  button = document.querySelector('button') as HTMLButtonElement
  other = document.querySelector('input') as HTMLInputElement
})
afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})
const enable = async () => {
  button.disabled = false
  await Promise.resolve()
}
const below = () => {
  const dialog = document.body.appendChild(document.createElement('div'))
  dialog.setAttribute('role', 'dialog')
  dialog.tabIndex = -1
  return dialog
}

describe('returnFocus', () => {
  it('waits for the button to be on again', async () => {
    returnFocus(button, true)
    expect(document.body).toHaveFocus()
    await enable()
    expect(button).toHaveFocus()
    vi.runAllTimers()
    expect(button).toHaveFocus()
  })

  it('goes to the main region when the button stays off, or has gone', () => {
    returnFocus(button, true)
    vi.runAllTimers()
    expect(main).toHaveFocus()
    main.blur()
    button.remove()
    returnFocus(button, true)
    expect(main).toHaveFocus()
  })

  it('an action that goes on: only the button gets it, however long that takes', async () => {
    returnFocus(button, false)
    vi.runAllTimers()
    expect(document.body).toHaveFocus()
    await enable()
    expect(button).toHaveFocus()
  })

  it.each([true, false])('does not take it from where the user went (over: %s)', async (over) => {
    returnFocus(button, over)
    other.focus()
    await enable()
    vi.runAllTimers()
    expect(other).toHaveFocus()
    other.blur()
    button.disabled = true
    await enable()
    expect(document.body).toHaveFocus() // and it no longer waits
  })

  it.each([
    ['right after a cancel: shown', true, false, false],
    ['after a cancel, scrolled meanwhile: the page stays', true, true, true],
    ['when an action that went on has ended: the page stays', false, false, true],
  ])('%s', async (_name, over, scroll, preventScroll) => {
    const focus = vi.spyOn(button, 'focus')
    returnFocus(button, over)
    if (scroll) document.dispatchEvent(new Event('scroll'))
    await enable()
    expect(button).toHaveFocus()
    expect(focus.mock.calls).toEqual([[{ preventScroll }]])
  })

  it('nor does a dialog below take it from there', () => {
    below()
    other.focus()
    returnFocus(button, true)
    expect(other).toHaveFocus()
  })

  it('a dialog still open below has it meanwhile, and keeps it when the button stays off', async () => {
    const dialog = below()
    returnFocus(button, true)
    expect(dialog).toHaveFocus()
    await enable()
    expect(button).toHaveFocus()
    button.disabled = true
    button.blur()
    returnFocus(button, true)
    vi.runAllTimers()
    expect(dialog).toHaveFocus()
  })
})
