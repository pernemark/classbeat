import { useLayoutEffect, useRef, useState } from 'react'
import { mixSteps, type MorphStep } from '../../lib/rideMorph'

const MOVE_MS = 300

const steps = (profile: readonly (readonly [number, number])[]): MorphStep[] =>
  profile.map(([zone, seconds]) => ({ length: seconds, zone, level: (6 + zone * 6.5) / 56 }))

/** The shape to draw: it moves from the old one to the new one, and changes at once under reduced motion. */
export function useMorph(profile: readonly (readonly [number, number])[]): MorphStep[] {
  const key = JSON.stringify(profile)
  const [shown, setShown] = useState(() => steps(profile))
  const at = useRef(shown)
  // Before the paint: the change is seen with the render that reads the key, not a frame later.
  useLayoutEffect(() => {
    const target = steps(JSON.parse(key) as [number, number][])
    const put = (next: MorphStep[]) => {
      at.current = next
      setShown(next)
    }
    if (typeof window.matchMedia !== 'function' || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      put(target)
      return
    }
    const from = at.current
    const first = 16 / MOVE_MS
    put(mixSteps(from, target, first))
    let start: number | null = null
    let frame = requestAnimationFrame(function move(now) {
      start ??= now
      const t = first + (now - start) / MOVE_MS
      put(mixSteps(from, target, t))
      if (t < 1) frame = requestAnimationFrame(move)
    })
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [key])
  return shown
}
