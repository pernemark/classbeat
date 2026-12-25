import { useEffect, useRef, useState } from 'react'
import { mixSteps, type MorphStep } from '../../lib/rideMorph'

const MOVE_MS = 300

const steps = (profile: readonly (readonly [number, number])[]): MorphStep[] =>
  profile.map(([zone, seconds]) => ({ length: seconds, zone, level: (6 + zone * 6.5) / 56 }))

/** The shape to draw: it moves from the old one to the new one, and changes at once under reduced motion. */
export function useMorph(profile: readonly (readonly [number, number])[]): MorphStep[] {
  const key = JSON.stringify(profile)
  const [shown, setShown] = useState(() => steps(profile))
  const at = useRef(shown)
  useEffect(() => {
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
    let start: number | null = null
    let frame = requestAnimationFrame(function move(now) {
      start ??= now
      // The first frame already moves: a change is seen within one frame of the key.
      const t = (now - start + 16) / MOVE_MS
      put(mixSteps(from, target, t))
      if (t < 1) frame = requestAnimationFrame(move)
    })
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [key])
  return shown
}
