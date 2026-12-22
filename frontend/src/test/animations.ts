// jsdom has no Web Animations: a stand-in for `Element.animate` that keeps what was asked for.

import { fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'

export interface FakeAnimation {
  element: Element
  keyframes: Keyframe[]
  options: KeyframeAnimationOptions
  /** What `getComputedTiming().progress` answers; null once it has arrived. */
  progress: number | null
  cancelled: boolean
  onfinish: (() => void) | null
  cancel: () => void
  effect: { getComputedTiming: () => { progress: number | null } }
}

/** Records every animation of the tests in this block, with motion allowed or not (`motion`). */
export function fakeAnimations() {
  const state = { made: [] as FakeAnimation[], motion: true }
  beforeEach(() => {
    state.made = []
    state.motion = true
    const nothing = () => undefined
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: state.motion && query === '(prefers-reduced-motion: no-preference)',
      media: query,
      onchange: null,
      addEventListener: nothing,
      removeEventListener: nothing,
      addListener: nothing,
      removeListener: nothing,
      dispatchEvent: () => false,
    }))
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      value(this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
        const animation: FakeAnimation = {
          element: this,
          keyframes,
          options,
          progress: 0,
          cancelled: false,
          onfinish: null,
          cancel: () => {
            animation.cancelled = true
          },
          effect: { getComputedTiming: () => ({ progress: animation.progress }) },
        }
        state.made.push(animation)
        return animation
      },
    })
  })
  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'animate')
  })
  return state
}

/** jsdom has no AnimationEvent, so React listens for the prefixed name there. */
export function animationEnd(element: Element) {
  fireEvent(element, new Event('webkitAnimationEnd', { bubbles: true }))
}
