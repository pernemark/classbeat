// Draws one roll of a number in the DOM and moves it (ADR 0013 section 2, amendment of 2026-12-22).

import { reelPosition, reelStrip, type Cell, type Reel } from '../../lib/odometer'

const DURATION_MS = 600
const STAGGER_MS = 60

export interface Roll {
  /** Where each moving digit is now, by its place from the right. */
  positions: () => Map<number, number>
  /** Stops the movement and takes the reels away. */
  stop: () => void
}

function span(className: string, text?: string): HTMLSpanElement {
  const element = document.createElement('span')
  element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

/**
 * Fills `host` with the cells and rolls the moving digits, the leftmost first. `done` runs once when
 * the last one has arrived, not when the roll is stopped.
 */
export function startRoll(host: HTMLElement, cells: readonly Cell[], done: () => void): Roll {
  const easing = getComputedStyle(host).getPropertyValue('--cb-ease').trim() || 'ease-out'
  const moving: { reel: Reel; animation: Animation }[] = []
  host.replaceChildren(
    ...cells.map(({ char, reel }) => {
      if (reel === null) return span('roll-cell', char)
      const { digits, from, to } = reelStrip(reel)
      const box = span('roll-reel')
      const size = box.appendChild(span('roll-size', char)) // gives the box its width and baseline
      const strip = box.appendChild(span('roll-strip'))
      size.dataset.digit = char
      strip.append(...digits.map((digit) => span('roll-digit', String(digit))))
      const animation = strip.animate(
        [{ transform: `translateY(${String(from)}%)` }, { transform: `translateY(${String(to)}%)` }],
        { duration: DURATION_MS, delay: moving.length * STAGGER_MS, easing, fill: 'both' },
      )
      moving.push({ reel, animation })
      return box
    }),
  )
  const last = moving.at(-1)
  if (last !== undefined) last.animation.onfinish = done
  return {
    positions: () =>
      new Map(
        moving.map(({ reel, animation }) => [
          reel.place,
          // No progress any more means the digit has arrived.
          reelPosition(reel, animation.effect?.getComputedTiming().progress ?? 1),
        ]),
      ),
    stop: () => {
      for (const { animation } of moving) {
        animation.onfinish = null
        animation.cancel()
      }
      host.replaceChildren()
    },
  }
}
