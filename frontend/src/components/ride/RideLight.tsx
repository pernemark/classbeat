import { useContext, type ReactNode } from 'react'
import type { Song } from '../../api/songs'
import { useSmallPhone } from '../../hooks/useSmallPhone'
import { useT } from '../../i18n/I18n'
import { gameLabel } from '../../lib/games'
import { zoneName } from '../../lib/profile'
import { knownBpm, placeAt, type Place } from '../../lib/ride/place_calc'
import { paceFigure, positionWord, timesLine, type Figure } from '../../lib/ride/placeWords'
import { clock } from '../../lib/workout'
import { zoneBg } from '../classes/zoneClasses'
import { RideSongLineContext, RideStateContext } from './rideContext'
import { useHeldZone } from './useHeldZone'

const longest = (texts: readonly string[]): string => texts.reduce((a, b) => (b.length > a.length ? b : a), '')

/**
 * A line that keeps the height its longest text needs, so that the ride under the light does not move
 * as the place moves: the longest is laid under the shown one, unseen. A word longer than the line breaks.
 */
const STEADY =
  'grid min-w-0 break-words *:col-start-1 *:row-start-1 *:min-w-0 after:invisible after:col-start-1 after:row-start-1 after:min-w-0 after:content-[attr(data-widest)]'

function Steady({ widest, className, children }: { widest: string; className: string; children: ReactNode }) {
  return (
    <p data-widest={widest} className={`m-0 ${STEADY} ${className}`}>
      <span>{children}</span>
    </p>
  )
}

/** Where a line has little room for the size of its text (a phone with large text), it is never cut. */
const LARGE_TEXT =
  '@max-[15rem]:after:line-clamp-none @max-[15rem]:after:overflow-visible @max-[15rem]:after:whitespace-normal @max-[15rem]:*:line-clamp-none @max-[15rem]:*:overflow-visible @max-[15rem]:*:whitespace-normal'

const SONG_LINE = `text-[0.9375rem] leading-snug font-semibold after:truncate *:truncate ${LARGE_TEXT}`

const hasNumber = (text: string) => /\d/.test(text)
/** The text with a number in it, held together: "70–90" and "Zone 5" are never broken in two. */
const whole = (text: string) => (hasNumber(text) ? text.replaceAll(' ', '\u00a0').replaceAll('–', '\u2060–\u2060') : text)

/** One text of a figure, as wide as the longest word it shows at any place of the ride (`all`, laid out with no height). */
function FigureText({ text, all, className }: { text: string; all: readonly string[]; className: string }) {
  const texts = [...new Set(all.map(whole))]
  // A number is always one line, so the longest of the words is the one that may need two.
  const words = texts.filter((one) => !hasNumber(one))
  return (
    <span data-words={texts.join(' ')} className={`block break-words hyphens-manual before:invisible before:block before:h-0 before:overflow-clip before:content-[attr(data-words)] ${className}`}>
      <span data-widest={longest(words.length > 0 ? words : texts)} className={STEADY}>
        <span className={hasNumber(text) ? 'whitespace-nowrap' : ''}>{text}</span>
      </span>
    </span>
  )
}

/**
 * A figure and its label. It takes the width of its longest word and a share of what is left, so that the
 * figures stand side by side where they fit, whatever the size of the text, and under each other where not.
 */
function Cell({ value, label, all }: { value: string; label: string; all: readonly Figure[] }) {
  return (
    <div className="flex w-min max-w-full min-w-0 grow flex-col">
      <FigureText text={value} all={all.map((one) => one.value)} className="font-display text-xl leading-tight font-extrabold sm:text-2xl" />
      <FigureText text={label} all={all.map((one) => one.label)} className="text-[0.8125rem] leading-tight" />
    </div>
  )
}

/** The line of the song while songs are found. The search's status says the count, and puts it here on a short screen (`RunningRide`). */
function FreeSongLine() {
  const t = useT()
  const short = useSmallPhone()
  const take = useContext(RideSongLineContext)
  if (take === null) return null
  const widest = short ? t('job.songs.ready', { ready: 88, count: 88 }) : '\u00a0'
  return <p ref={take} aria-hidden="true" data-testid="light-songs" data-widest={widest} className={`m-0 ${STEADY} ${SONG_LINE}`} />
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
  const pace = paceFigure(place.bar, running)
  const zoneFigure = (b: Place['bar']): Figure => ({ value: t('place.zone', { zone: b.zone }), label: zoneName(b.zone) })
  // The interval's game, when it is one, and its cue; the widest of them holds the line's height.
  const aboutBar = (b: Place['bar']) => [b.game === undefined ? '' : gameLabel(b.game), b.cue].filter((part) => part !== '').join(' · ')
  const aboutSong = (one: Song) => {
    const bpm = knownBpm({ song: one })
    return [bpm === null ? '' : t('place.bpm', { bpm }), one.title, one.artist].filter((part) => part !== '').join(' · ')
  }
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
        <p className="m-0 min-w-0 text-[0.875rem] font-semibold tabular-nums">{timesLine(place)}</p>
      </div>
      {widestSaid === '' ? null : (
        <Steady widest={widestSaid} className={`text-base leading-snug max-sm:after:line-clamp-2 max-sm:*:line-clamp-2 ${LARGE_TEXT}`}>
          {running ? null : <strong>{positionWord(place)}</strong>}
          {running || aboutBar(bar) === '' ? '' : ' · '}
          {aboutBar(bar)}
        </Steady>
      )}
      <div data-testid="ride-figures" className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
        <Cell {...zoneFigure(bar)} all={ride.bars.map(zoneFigure)} />
        <Cell {...pace} all={ride.bars.map((b) => paceFigure(b, running))} />
        <Cell value={clock(place.left)} label={t('place.left')} all={ride.bars.map((b) => ({ value: clock(b.sec), label: t('place.left') }))} />
      </div>
      {ride.songs.length > 0 ? (
        // One line, the tempo first so that a long title never cuts it.
        <Steady widest={longest(ride.songs.map(aboutSong))} className={SONG_LINE}>
          {song === null ? '' : aboutSong(song)}
        </Steady>
      ) : (
        <FreeSongLine />
      )}
    </div>
  )
}
