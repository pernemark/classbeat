import { useEffect, useRef, useState } from 'react'
import { holdColour, type Held } from '../../lib/ride/hold_policy'

/** The zone whose colour the light shows: the place's, held by `holdColour`. */
export function useHeldZone(wanted: number): number {
  const [shown, setShown] = useState(wanted)
  const held = useRef<Held>({ zone: wanted, since: Number.NEGATIVE_INFINITY })
  useEffect(() => {
    let timer: number | undefined
    const ask = () => {
      const next = holdColour(held.current, wanted, performance.now())
      held.current = next.held
      if (next.waitMs === null) setShown(next.held.zone)
      else timer = window.setTimeout(ask, next.waitMs)
    }
    timer = window.setTimeout(ask, 0)
    return () => {
      window.clearTimeout(timer)
    }
  }, [wanted])
  return shown
}
