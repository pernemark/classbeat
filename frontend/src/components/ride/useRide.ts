import { useCallback, useEffect, useMemo, useState } from 'react'
import type { DraftSegment } from '../../api/draftTypes'
import type { Song } from '../../api/songs'
import { clampAt, keptPlace, rideOf } from '../../lib/ride/place_calc'
import { STEP_MS, TICK_MS, advance, startFrom, stepOn } from '../../lib/ride/rehearse_calc'

const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

/**
 * The one place of a ride, and the rehearsal that runs it past. Another `version` stops the
 * rehearsal; the place stays in its part.
 */
export function useRide(segments: DraftSegment[], songs: readonly Song[] | null, version: string) {
  const ride = useMemo(() => rideOf(segments, songs), [segments, songs])
  const [state, setState] = useState<{ at: number; from: number | null }>({ at: 0, from: null })
  const [shown, setShown] = useState({ version, ride })
  if (shown.version !== version || shown.ride !== ride) {
    setShown({ version, ride })
    setState((s) => ({ at: keptPlace(shown.ride, ride, s.at), from: shown.version === version ? s.from : null }))
  }
  const playing = state.from !== null
  const { total, bars } = ride

  useEffect(() => {
    if (!playing) return
    const stepped = reducedMotion()
    let last = performance.now()
    const id = window.setInterval(
      () => {
        const now = performance.now()
        const elapsed = now - last
        last = now
        setState((s) => {
          if (s.from === null) return s
          const next = stepped ? stepOn(bars, total, s.at) : advance(total, s.at, elapsed)
          return { at: next.at, from: next.done ? null : s.from }
        })
      },
      stepped ? STEP_MS : TICK_MS,
    )
    return () => {
      window.clearInterval(id)
    }
  }, [playing, total, bars])

  const take = useCallback(
    (at: number) => {
      setState({ at: clampAt(total, at), from: null })
    },
    [total],
  )
  const toggle = useCallback(() => {
    setState((s) => {
      if (s.from !== null) return { at: s.at, from: null }
      const at = startFrom(total, s.at)
      return { at, from: at }
    })
  }, [total])
  const stop = useCallback(() => {
    setState((s) => (s.from === null ? s : { at: s.at, from: null }))
  }, [])

  // A class that became shorter under the place.
  return { ride, at: clampAt(total, state.at), from: state.from, take, toggle, stop }
}
