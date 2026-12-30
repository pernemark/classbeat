import { useDeferredValue, useMemo } from 'react'
import { assumedList, drawnRide, readList } from '../../lib/rideListed'
import { sketchRide } from '../../lib/rideSketch'
import type { Sport } from '../../lib/sportHint'

/**
 * The browser's rough reading of the words (ADR 0043 section 5), for the screen only: it is never sent.
 * The words are deferred, so that typing is never held up by the reading.
 */
export function useSketch(words: string, sport: Sport, maxMinutes: number | null) {
  const text = useDeferredValue(words)
  const sketch = useMemo(() => (text.trim() === '' ? null : sketchRide(text)), [text])
  return useMemo(
    () =>
      sketch === null
        ? null
        : { words: text, read: readList(sketch), assumed: assumedList(sketch), music: sketch.read.music, ride: drawnRide(sketch, maxMinutes, sport) },
    [sketch, text, sport, maxMinutes],
  )
}

export type Sketched = NonNullable<ReturnType<typeof useSketch>>
