import { Music } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { cn } from '../../lib/cn'
import { FALL, FALL_MS, landing, type ReadySongs } from '../../lib/songMarks_calc'

/**
 * One slot for each song of the list, as wide as the ride over it (#1665). A slot says that the song
 * at that number is ready, and nothing about where in the ride it plays, which is not known yet. A
 * note falls into the slot of a song that has just become ready, one at a time; under reduced motion
 * the slot is simply full. When the stage is over and songs are still missing, the whole row fades
 * away and keeps its height until the list arrives: no slot is left looking as if it failed, and
 * nothing moves. The same while another song is looked for and when the work starts again. A picture: the line "n of m songs ready" says the same in words.
 */
export function SongSlots({ songs }: { songs: ReadySongs }) {
  const row = useRef<HTMLDivElement>(null)
  const drawn = useRef<readonly number[]>([])
  const { positions, of, room, counted } = songs
  const key = positions.join()
  useEffect(() => {
    const now = key === '' ? [] : key.split(',').map(Number)
    const fall = landing(drawn.current, now)
    drawn.current = now
    if (!window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return
    fall.forEach((position, i) => {
      const note = row.current?.querySelector<HTMLElement>(`[data-slot="${String(position)}"] > span`)
      // `backwards`: a note that waits its turn leaves its slot empty.
      note?.animate?.(FALL, { duration: FALL_MS, delay: i * FALL_MS, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'backwards' })
    })
  }, [key])
  if (room === null) return null
  return (
    <div
      ref={row}
      aria-hidden="true"
      data-testid="song-slots"
      className={cn(
        'flex w-full pt-2 motion-safe:transition-opacity motion-safe:duration-300 [@media(max-width:40rem)_and_(max-device-height:42rem)]:pt-1',
        room > 24 ? 'gap-px' : 'gap-1',
        !counted && (of === null || positions.length < of) && 'opacity-0',
      )}
    >
      {Array.from({ length: room }, (_, i) => {
        const filled = positions.includes(i + 1)
        return (
          <span
            key={i}
            data-slot={i + 1}
            data-filled={filled}
            className="@container relative h-6 min-w-0 flex-1 rounded-sm border border-muted [@media(max-width:40rem)_and_(max-device-height:42rem)]:h-5"
          >
            {filled ? (
              <span className="absolute -inset-px flex items-center justify-center rounded-sm bg-text text-bg">
                <Music size={12} strokeWidth={2.5} className="hidden @min-[14px]:block" />
              </span>
            ) : null}
          </span>
        )
      })}
    </div>
  )
}
