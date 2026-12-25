import { useContext, type ReactNode } from 'react'
import { useT } from '../../i18n/I18n'
import { gameLabel } from '../../lib/games'
import { zoneName } from '../../lib/profile'
import { knownBpm, placeAt, type Place } from '../../lib/ride/place_calc'
import { paceFigure, positionWord, timesLine } from '../../lib/ride/placeWords'
import { clock } from '../../lib/workout'
import { zoneBg } from '../classes/zoneClasses'
import { RideStateContext } from './rideContext'
import { useHeldZone } from './useHeldZone'

const longest = (texts: readonly string[]): string => texts.reduce((a, b) => (b.length > a.length ? b : a), '')

/**
 * A line that keeps the height its longest text needs, so that the ride under the light does not move
 * as the place moves: the longest is laid under the shown one, unseen.
 */
function Steady({ widest, className, children }: { widest: string; className: string; children: ReactNode }) {
  return (
    <p
      data-widest={widest}
      className={`m-0 grid min-w-0 break-words *:col-start-1 *:row-start-1 after:invisible after:col-start-1 after:row-start-1 after:content-[attr(data-widest)] ${className}`}
    >
      <span>{children}</span>
    </p>
  )
}

function Cell({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col">
      <span className="font-display text-xl leading-tight font-extrabold break-words sm:text-2xl">
        {/* A range of numbers is never broken in two (the display type sets its own wrapping). */}
        <span className={/\d/.test(value) ? 'whitespace-nowrap' : ''}>{value}</span>
      </span>
      <span className="text-[0.8125rem] leading-tight break-words">{label}</span>
    </div>
  )
}

/** The place's part, large, on the colour of its zone, above the ride. Not a live region. */
export function RideLight() {
  const state = useContext(RideStateContext)
  const t = useT()
  const place = state === null ? null : placeAt(state.ride, state.at)
  const zone = useHeldZone(place?.bar.zone ?? 1)
  if (state === null || place === null) return null
  const { ride, running } = state
  const { bar, song } = place
  const bpm = knownBpm(place)
  const pace = paceFigure(place, running)
  // The interval's game, when it is one, and its cue; the widest of them holds the line's height.
  const aboutBar = (b: Place['bar']) => [b.game === undefined ? '' : gameLabel(b.game), b.cue].filter((part) => part !== '').join(' · ')
  const widest = longest(ride.bars.map(aboutBar))
  const widestSaid = running ? widest : [t('class.position.standing'), widest].filter((part) => part !== '').join(' · ')
  return (
    <div
      data-testid="ride-light"
      data-zone={zone}
      className={`ride-light @container flex flex-col gap-1 rounded-lg px-4 py-2 text-on-zone sm:py-3 ${zoneBg(zone)}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <Steady widest={longest(ride.partNames)} className="font-display text-[clamp(2.25rem,13cqw,4rem)] leading-none font-extrabold">
          {place.partName}
        </Steady>
        <p className="m-0 text-[0.875rem] font-semibold whitespace-nowrap tabular-nums">{timesLine(place)}</p>
      </div>
      {widestSaid === '' ? null : (
        <Steady widest={widestSaid} className="text-base leading-snug max-sm:after:line-clamp-2 max-sm:*:line-clamp-2">
          {running ? null : <strong>{positionWord(place)}</strong>}
          {running || aboutBar(bar) === '' ? '' : ' · '}
          {aboutBar(bar)}
        </Steady>
      )}
      <div className="grid grid-cols-[6rem_1fr_1fr] gap-x-2 tabular-nums @sm:grid-cols-3">
        <Cell value={t('place.zone', { zone: bar.zone })} label={zoneName(bar.zone)} />
        <Cell value={pace.value} label={pace.label} />
        <Cell value={clock(place.left)} label={t('place.left')} />
      </div>
      {ride.songs.length > 0 ? (
        // One line, the tempo first so that a long title never cuts it.
        <p className="m-0 min-h-5 truncate text-[0.9375rem] leading-snug font-semibold">
          {song === null ? '' : [bpm === null ? '' : t('place.bpm', { bpm }), song.title, song.artist].filter((part) => part !== '').join(' · ')}
        </p>
      ) : null}
    </div>
  )
}
