import { useCallback, useLayoutEffect, useRef } from 'react'
import { pillMove, samePill, type PillBox } from './pill-move'

/** The box of `option` inside `group`, or null when nothing is laid out (hidden, or no layout). */
function measure(group: HTMLElement, option: HTMLElement): PillBox | null {
  const outer = group.getBoundingClientRect()
  const inner = option.getBoundingClientRect()
  if (inner.width === 0 || group.offsetWidth === 0) return null
  // Rects include an ancestor's scale; offsetWidth does not. Rounding alone is not a scale.
  const ratio = outer.width / group.offsetWidth
  const scale = Math.abs(ratio - 1) < 0.01 ? 1 : ratio
  const px = (value: number) => Math.round((value / scale) * 100) / 100
  return {
    left: px(inner.left - outer.left),
    right: px(outer.right - inner.right),
    top: px(inner.top - outer.top),
    height: px(inner.height),
  }
}

/**
 * Keeps one pill behind the checked radio of `group` (styles in motion-app.css). Until the pill is
 * placed, and whenever it cannot be, the checked option keeps its own selected look: so it is
 * selected without script and in prerendered markup, which gets no `style` attribute.
 * `options` identifies the option set, so new options are watched for size changes too.
 */
export function useGlidingPill(options: string) {
  const group = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  const last = useRef<{ option: string; box: PillBox } | null>(null)

  const place = useCallback(() => {
    const root = group.current
    const mark = pill.current
    if (!root || !mark) return
    const option = root.querySelector<HTMLButtonElement>('[role="radio"][aria-checked="true"]')
    const box = option ? measure(root, option) : null
    if (!option || !box) {
      last.current = null
      mark.hidden = true
      delete mark.dataset.dir
      delete root.dataset.pill
      return
    }
    mark.toggleAttribute('data-disabled', option.disabled)
    const id = option.dataset.value ?? ''
    const before = last.current
    if (before && before.option === id && samePill(before.box, box)) return
    const move = pillMove(before?.box ?? null, box, before?.option !== id)
    // The direction first: it chooses which edge's transition is delayed.
    if (move === 'jump') delete mark.dataset.dir
    else mark.dataset.dir = move
    for (const side of ['left', 'right', 'top', 'height'] as const) mark.style.setProperty(side, `${String(box[side])}px`)
    mark.hidden = false
    root.dataset.pill = ''
    last.current = { option: id, box }
  }, [])

  useLayoutEffect(place)

  // A resize, a new row or a font that arrives late.
  useLayoutEffect(() => {
    const root = group.current
    if (!root) return
    const observer = new ResizeObserver(place)
    for (const element of [root, ...root.querySelectorAll('[role="radio"]')]) observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [place, options])

  return { group, pill }
}
