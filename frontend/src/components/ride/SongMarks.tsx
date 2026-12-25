import { useEffect, useRef } from 'react'
import { FLIGHT_MS, flight, landing, markPlace } from '../../lib/songMarks_calc'

/**
 * The marks on a ride, one for each song that is ready (#1665), lying over the ride's own box. A
 * song that has just become ready flies to its place along a short arc; under reduced motion, and for marks that come many at once,
 * it is simply there. A picture: the line "n of m songs ready" says the same in words.
 */
export function SongMarks({
  positions,
  of,
  heightAt,
}: {
  positions: readonly number[]
  of: number
  /** How high the ride is at a percent of its width, in percent of its box. */
  heightAt: (percent: number) => number
}) {
  const row = useRef<HTMLDivElement>(null)
  const drawn = useRef<readonly number[]>([])
  useEffect(() => {
    const fly = landing(drawn.current, positions)
    drawn.current = positions
    if (!window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return
    for (const position of fly) {
      // The dot inside the mark: the mark itself is centred with `translate`, which the flight would replace.
      const dot = row.current?.querySelector<HTMLElement>(`[data-position="${String(position)}"] > span`)
      dot?.animate?.(flight(), { duration: FLIGHT_MS, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' })
    }
  }, [positions])
  return (
    <div ref={row} aria-hidden="true" data-testid="song-marks" className="pointer-events-none absolute inset-0">
      {positions.map((position) => {
        const left = markPlace(position, of)
        return (
          <span
            key={position}
            data-position={position}
            className="absolute -translate-x-1/2"
            style={{ left: `${String(left)}%`, bottom: `calc(${String(heightAt(left))}% + 0.25rem)`, width: `min(0.75rem, calc(${String(100 / of)}% - 1px))` }}
          >
            <span className="block aspect-square w-full rounded-full bg-text" />
          </span>
        )
      })}
    </div>
  )
}
