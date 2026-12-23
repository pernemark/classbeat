// jsdom has no Web Animations: a stand-in for `Element.animate` that keeps what was asked for.

import { act, fireEvent } from '@testing-library/react'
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
  const state = {
    made: [] as FakeAnimation[],
    motion: true,
    narrow: false,
    /** Who listens for a media query to change; `widen` sets the width and tells them. */
    listeners: new Set<() => void>(),
    widen: (narrow: boolean) => {
      state.narrow = narrow
      act(() => {
        for (const listener of [...state.listeners]) listener()
      })
    },
  }
  beforeEach(() => {
    state.made = []
    state.motion = true
    state.narrow = false
    state.listeners.clear()
    const nothing = () => undefined
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() {
        return query === '(prefers-reduced-motion: no-preference)' ? state.motion : query === '(max-width: 1023px)' && state.narrow
      },
      media: query,
      onchange: null,
      addEventListener: (_: string, listener: () => void) => {
        if (query === '(max-width: 1023px)') state.listeners.add(listener)
      },
      removeEventListener: (_: string, listener: () => void) => {
        state.listeners.delete(listener)
      },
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

export interface FakeObserver {
  observed: Element[]
  options: IntersectionObserverInit | undefined
  disconnected: boolean
  /**
   * Reports the observed card, `box` high on a `viewport` high screen, with `visible` pixels of it
   * come up from the bottom edge.
   */
  show: (visible: number, box?: number, viewport?: number) => void
}

/** A stand-in IntersectionObserver for the tests of this block; `made` lists each one built. */
export function fakeObservers() {
  const state = { made: [] as FakeObserver[] }
  beforeEach(() => {
    state.made = []
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        readonly fake: FakeObserver
        constructor(callback: (entries: unknown[]) => void, options?: IntersectionObserverInit) {
          this.fake = {
            observed: [],
            options,
            disconnected: false,
            show: (visible, box = 200, viewport = 800) => {
              if (this.fake.disconnected) return // as in a browser: nothing more is reported
              act(() => {
                callback([
                  {
                    isIntersecting: visible > 0,
                    boundingClientRect: { top: viewport - visible, bottom: viewport - visible + box },
                    rootBounds: { height: viewport },
                  },
                ])
              })
            },
          }
          state.made.push(this.fake)
        }
        observe(element: Element) {
          this.fake.observed.push(element)
        }
        disconnect() {
          this.fake.disconnected = true
        }
      },
    )
  })
  return state
}

/** jsdom has no AnimationEvent, so React listens for the prefixed name there. */
export function animationEnd(element: Element) {
  fireEvent(element, new Event('webkitAnimationEnd', { bubbles: true }))
}
