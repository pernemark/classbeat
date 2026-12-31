import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useFocusAnswer } from './useFocusAnswer'

// The focus may follow the next step only for the user's own sign-in, once, and never out of a place in use (#1664).

let place: { current: HTMLElement }
let field: HTMLTextAreaElement
const button = () => place.current.querySelector('button')

beforeEach(() => {
  document.body.innerHTML = '<section><button>Find songs</button></section><p>Some words</p><textarea></textarea>'
  place = { current: document.querySelector('section')! }
  field = document.querySelector('textarea')!
})
afterEach(() => {
  document.getSelection()?.removeAllRanges()
  document.body.innerHTML = ''
})

const steps = (first: string | null = 'mowl') =>
  renderHook(({ step, answer }: { step: string | null; answer: number }) => { useFocusAnswer(place, step, answer) }, { initialProps: { step: first, answer: 0 } })

describe('the focus after a sign-in made from the next step', () => {
  it('follows the change the sign-in made, and no later one', () => {
    const { rerender } = steps()
    rerender({ step: 'mowl', answer: 1 })
    rerender({ step: 'find', answer: 1 })
    expect(button()).toHaveFocus()
    button()?.blur()
    rerender({ step: null, answer: 1 })
    rerender({ step: 'find', answer: 1 })
    expect(document.body).toHaveFocus()
  })

  it('is used up by a message or a job that hides the step first', () => {
    const { rerender } = steps()
    rerender({ step: 'mowl', answer: 1 })
    rerender({ step: null, answer: 1 })
    rerender({ step: 'find', answer: 1 })
    expect(document.body).toHaveFocus()
  })

  it('does not follow a change without a sign-in here (another tab)', () => {
    const { rerender } = steps()
    rerender({ step: 'find', answer: 0 })
    expect(document.body).toHaveFocus()
  })

  const signedIn = (): void => {
    const { rerender } = steps()
    rerender({ step: 'mowl', answer: 1 })
    rerender({ step: 'find', answer: 1 })
  }

  it('leaves someone who types where they are', () => {
    field.focus()
    signedIn()
    expect(field).toHaveFocus()
  })

  it('leaves selected text alone', () => {
    document.getSelection()?.selectAllChildren(document.querySelector('p')!)
    signedIn()
    expect(button()).not.toHaveFocus()
  })

  it('leaves an open dialog alone', () => {
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div>')
    signedIn()
    expect(button()).not.toHaveFocus()
  })
})
