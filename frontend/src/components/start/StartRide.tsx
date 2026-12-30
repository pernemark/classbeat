import { TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useT } from '../../i18n/I18n'
import type { TFunction } from '../../i18n/t'
import { cn } from '../../lib/cn'
import { rideShape } from '../../lib/rideShape'
import { isFaintZone, zoneFill } from '../classes/zoneClasses'
import { RideDrawing } from '../ride/RideDrawing'
import { readLabel } from './readLabels'
import { TOUCH } from './touch'
import { useMorph } from './useMorph'
import type { Sketched } from './useSketch'
import type { WordsEdit } from './useWordsEdit'
import { WARNING } from './warning'

// An example (zone, seconds) for an empty box: warm-up, three building hills, a sprint finish.
const EXAMPLE: [number, number][] = [
  [1, 300], [2, 240], [3, 360], [2, 120], [3, 360], [4, 240], [2, 120], [4, 300], [5, 240], [2, 120], [7, 60], [1, 300],
]

/** How long typing has paused before the shape is read out. */
const PAUSE_MS = 1000

/** "45 min, 3 climbs, hard": the shape in one short text. */
function summary(t: TFunction, sketch: Sketched): string {
  const all = [...sketch.read, ...sketch.assumed]
  const parts = (['climbs', 'sprints', 'intervals', 'effort'] as const).flatMap((field) => {
    const item = all.find((i) => i.field === field)
    return item === undefined ? [] : [readLabel(t, item)]
  })
  return t('start.ride.summary', { parts: [t('start.read.minutes', { count: sketch.ride.minutes }), ...parts].join(', ') })
}

/** The text once the words have stood still; nothing for the words that were there at first. */
function useSettled(words: string, text: string): string {
  const [first] = useState(words)
  const [said, setSaid] = useState('')
  useEffect(() => {
    if (words === first && said === '') return
    const timer = setTimeout(() => {
      setSaid(text)
    }, PAUSE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [words, text, first, said])
  return said
}

/**
 * The ride under the form, drawn while the instructor writes (#1662): the zone colours under a dashed
 * outline, called a rough shape; with no words, an example that says it is one. It is a picture of the
 * words and no part of the request.
 */
export function StartRide({
  sketch,
  edit,
  maxMinutes,
  fill = false,
}: {
  sketch: Sketched | null
  edit: WordsEdit
  maxMinutes: number | null
  /** The front page (#1663): as wide as the page and as tall as its place, the words kept to the content width. */
  fill?: boolean
}) {
  const t = useT()
  const profile = sketch?.ride.profile ?? EXAMPLE
  const steps = useMorph(profile)
  const shape = rideShape(steps, { width: 200, base: 56, rise: 56, slant: 0.8 })
  const spoken = sketch === null ? '' : summary(t, sketch)
  const heard = useSettled(sketch?.words ?? '', spoken)
  const over = sketch?.ride.over ?? null
  return (
    <section className={cn('flex flex-col gap-1.5', fill ? 'flex-1' : '-mx-4 sm:mx-0')} data-testid="start-ride">
      {over === null ? null : (
        <div className="px-4 sm:px-0" data-testid="over-plan">
          <div className={WARNING}>
            <TriangleAlert aria-hidden="true" size={18} className="shrink-0" />
            <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              {t('start.ride.over', { minutes: over })}
              <button
                type="button"
                data-screen-only=""
                onClick={() => {
                  edit.correct('length', maxMinutes)
                }}
                className={`${TOUCH} inline-flex min-h-9 cursor-pointer items-center edge-control rounded-md bg-bg px-3 font-semibold text-text hover:bg-raised focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus`}
              >
                {t('start.ride.shorten', { minutes: over })}
              </button>
            </p>
          </div>
        </div>
      )}
      <svg
        role="img"
        aria-label={sketch === null ? t('start.sketch.aria') : spoken}
        viewBox="0 0 200 56"
        preserveAspectRatio="none"
        className={cn('@container block w-full bg-ride-ground', fill ? 'shrink-0 grow basis-24' : 'h-28 sm:rounded-md')}
      >
        <RideDrawing shape={shape} dashed fill={(i) => zoneFill(steps[i]?.zone ?? 1)} faint={(i) => isFaintZone(steps[i]?.zone ?? 1)} />
      </svg>
      <p
        className={cn(
          'm-0 flex flex-wrap items-baseline gap-x-2 px-4 text-[0.875rem] text-muted',
          fill ? 'mx-auto w-full max-w-5xl' : 'sm:px-0',
        )}
      >
        {sketch === null ? (
          t('start.ride.example')
        ) : (
          <>
            <strong className="text-text">{t('start.ride.rough')}</strong>
            <span>{t('start.read.minutes', { count: sketch.ride.minutes })}</span>
          </>
        )}
      </p>
      <p className="sr-only" role="status" data-testid="ride-said">
        {heard}
      </p>
    </section>
  )
}
