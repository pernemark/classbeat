import { render } from '@testing-library/react'
import { StrictMode } from 'react'
import { describe, expect, it } from 'vitest'
import { clock } from '../../lib/workout'
import { fakeAnimations } from '../../test/animations'
import { RollingNumber } from './rolling-number'

const fake = fakeAnimations()

function show(value: number) {
  const view = render(<RollingNumber value={value} format={clock} />, { wrapper: StrictMode })
  const root = view.container.firstElementChild as HTMLElement
  const [words, reels] = [...root.children] as [HTMLElement, HTMLElement]
  return {
    ...view,
    root,
    words,
    reels,
    to: (next: number) => {
      view.rerender(<RollingNumber value={next} format={clock} />)
    },
  }
}

/** The digits of each moving column, top to bottom. */
const strips = (reels: HTMLElement) => [...reels.querySelectorAll('.roll-strip')].map((s) => s.textContent)
const moves = () => fake.made.map((a) => [a.keyframes[0]?.transform, a.keyframes[1]?.transform])

describe('RollingNumber', () => {
  it('is only its text on the first render: nothing moves', () => {
    const { root, words, reels } = show(2700)
    expect(root.textContent).toBe('45:00')
    expect(words).not.toHaveClass('sr-only')
    expect(reels.childElementCount).toBe(0)
    expect(fake.made).toHaveLength(0)
  })

  it('rolls the changed digits, the left one first, and gives assistive technology the new value once', () => {
    const { words, reels, to, container } = show(2700) // 45:00
    to(3000) // 50:00
    expect(words.textContent).toBe('50:00')
    expect(words).toHaveClass('sr-only')
    expect(reels).toHaveAttribute('aria-hidden', 'true')
    expect(words.closest('[aria-hidden]')).toBeNull()
    expect(container.querySelectorAll('[role], [aria-live], [aria-label]')).toHaveLength(0)
    expect(strips(reels)).toEqual(['45', '567890'])
    expect(fake.made.map((a) => a.options.delay)).toEqual([0, 60])
    expect(fake.made.map((a) => a.options.duration)).toEqual([600, 600])
    expect(moves()[0]).toEqual(['translateY(0%)', 'translateY(-50%)'])
    // The colon and the zeros stand.
    expect([...reels.querySelectorAll(':scope > .roll-cell')].map((c) => c.textContent)).toEqual([':', '0', '0'])
  })

  it('rolls down for a shorter class', () => {
    const { reels, to } = show(3000) // 50:00
    to(2700) // 45:00
    expect(strips(reels)).toEqual(['45', '567890'])
    // The column starts at its bottom (the old digit) and comes to its top: the digits move down.
    expect(moves()[0]).toEqual(['translateY(-50%)', 'translateY(0%)'])
  })

  it('goes back to plain text when the last digit has arrived', () => {
    const { words, reels, to } = show(2700)
    to(3000)
    expect(fake.made[0]?.onfinish).toBeNull()
    fake.made.at(-1)?.onfinish?.()
    expect(words).not.toHaveClass('sr-only')
    expect(reels.childElementCount).toBe(0)
    expect(fake.made.every((a) => a.cancelled)).toBe(true)
  })

  it('takes a new value mid-roll from where the digits are', () => {
    const { words, reels, to } = show(2700) // 45:00
    to(3000) // rolling to 50:00
    const [tens, units] = fake.made
    tens!.progress = 0.5 // at 4.5
    units!.progress = 0.4 // 5 to 10: at 7
    to(3600) // 60:00
    expect(tens!.cancelled && units!.cancelled).toBe(true)
    expect(words.textContent).toBe('60:00')
    expect(strips(reels)).toEqual(['456', '7890'])
    expect(fake.made[2]?.keyframes[0]?.transform).toBe(`translateY(${String((-0.5 * 100) / 3)}%)`)
    // The old roll's end does not take the new one away.
    units!.onfinish?.()
    expect(reels.childElementCount).toBeGreaterThan(0)
  })

  it('leaves a roll alone when the value moves but what it shows does not', () => {
    const { to } = show(2700)
    to(3000)
    to(3000.2) // still 50:00
    expect(fake.made).toHaveLength(2)
    expect(fake.made.every((animation) => !animation.cancelled)).toBe(true)
  })

  it('shows the new value at once under reduced motion', () => {
    fake.motion = false
    const { words, reels, to } = show(2700)
    to(3000)
    expect(words.textContent).toBe('50:00')
    expect(words).not.toHaveClass('sr-only')
    expect(reels.childElementCount).toBe(0)
    expect(fake.made).toHaveLength(0)
  })

  it('shows the new value at once where an element cannot be animated', () => {
    Reflect.deleteProperty(Element.prototype, 'animate')
    const { words, reels, to } = show(2700)
    to(3000)
    expect(words.textContent).toBe('50:00')
    expect(words).not.toHaveClass('sr-only')
    expect(reels.childElementCount).toBe(0)
  })

  it('cancels its roll when it leaves the page', () => {
    const { to, unmount } = show(2700)
    to(3000)
    unmount()
    expect(fake.made.every((a) => a.cancelled && a.onfinish === null)).toBe(true)
  })
})
