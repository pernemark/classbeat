import { useDeferredValue, useMemo } from 'react'
import type { RideReader } from '../../lib/rideReader'
import type { Sport } from '../../lib/sportWords'

/**
 * The browser's rough reading of the words (ADR 0043 section 5), for the screen only: it is never sent.
 * The words are deferred, so that typing is never held up by the reading. Null for an empty box, and while the front page's reader is still loading.
 */
export function useSketchWith(reader: RideReader | null, words: string, sport: Sport, maxMinutes: number | null) {
  const text = useDeferredValue(words)
  const sketch = useMemo(() => (reader === null || text.trim() === '' ? null : reader.sketchRide(text)), [reader, text])
  return useMemo(
    () =>
      reader === null || sketch === null
        ? null
        : { words: text, read: reader.readList(sketch), assumed: reader.assumedList(sketch), music: sketch.read.music, ride: reader.drawnRide(sketch, maxMinutes, sport) },
    [reader, sketch, text, sport, maxMinutes],
  )
}

export type Sketched = NonNullable<ReturnType<typeof useSketchWith>>
