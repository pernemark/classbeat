import { useLayoutEffect, useRef } from 'react'
import { cn } from '../../lib/cn'
import { planRoll } from '../../lib/odometer'
import { startRoll, type Roll } from './roll'

/**
 * A number whose digits roll to a new value (ADR 0013 section 2, amendment of 2026-12-22): up when
 * it grows, down when it shrinks, the left digit first. At rest, on the first render and under
 * reduced motion it is only the text. While it rolls the text stays for assistive technology (out of
 * sight) and the reels are hidden from it. `format` writes the value; its digits must be 0 to 9.
 */
export function RollingNumber({
  value,
  format,
  className,
}: {
  value: number
  format: (value: number) => string
  className?: string
}) {
  const text = format(value)
  const label = useRef<HTMLSpanElement>(null)
  const host = useRef<HTMLSpanElement>(null)
  const shown = useRef({ value, text })
  const roll = useRef<{ running: Roll; rest: () => void } | null>(null)

  useLayoutEffect(() => {
    const before = shown.current
    shown.current = { value, text }
    if (before.text === text) return
    const positions = roll.current?.running.positions() // a roll still moving goes on from where it is
    roll.current?.rest()
    const reels = host.current
    const words = label.current
    if (reels === null || words === null) return
    if (typeof reels.animate !== 'function' || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return
    const cells = planRoll(before.text, text, value > before.value, positions)
    if (cells.every((cell) => cell.reel === null)) return
    const rest = () => {
      roll.current?.running.stop()
      roll.current = null
      words.classList.remove('sr-only')
    }
    words.classList.add('sr-only')
    roll.current = { running: startRoll(reels, cells, rest), rest }
  }, [value, text])

  useLayoutEffect(
    () => () => {
      roll.current?.rest()
    },
    [],
  )

  return (
    <span className={cn('relative inline-block whitespace-nowrap tabular-nums', className)}>
      <span ref={label}>{text}</span>
      <span ref={host} aria-hidden="true" />
    </span>
  )
}
