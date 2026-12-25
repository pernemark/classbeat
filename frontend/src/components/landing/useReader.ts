import { useCallback, useEffect, useRef, useState } from 'react'
import type { RideReader } from '../../lib/rideReader'
import { loadReader } from './loadReader'

/**
 * The reader for the front page (#1663): loaded right after the first paint, or at the first focus or key when
 * that comes first. Null until then: the box works, and the example ride stands. A load that failed is tried
 * once more at the next key, and nothing is said of it: the words are kept for the start page all the same
 * (`lib/chunkReload` leaves a page with this box alone, since a reload would lose what is being written).
 */
export function useReader() {
  const [reader, setReader] = useState<RideReader | null>(null)
  const state = useRef({ tries: 0, loading: false })

  const load = useCallback((most: number) => {
    const held = state.current
    if (held.loading || held.tries >= most) return
    held.tries += 1
    held.loading = true
    loadReader().then(
      (loaded) => {
        setReader(loaded) // stays `loading`: there is nothing more to ask for
      },
      () => {
        held.loading = false
      },
    )
  }, [])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        load(1)
      })
    })
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [load])

  return {
    reader,
    /** The box has the focus. */
    focused: useCallback(() => {
      load(1)
    }, [load]),
    /** A key: also the second try. */
    keyed: useCallback(() => {
      load(2)
    }, [load]),
  }
}
