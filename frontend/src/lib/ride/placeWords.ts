import { t } from '../../i18n/t'
import { gameLabel } from '../games'
import { inclineText, zoneName } from '../profile'
import { clock } from '../workout'
import { knownBpm, type Place } from './place_calc'

// The words of the place, for the light above the ride and for the slider's one full text.

export interface Figure {
  value: string
  label: string
}

/** Turns a minute, or the incline of a run. */
export function paceFigure(place: Place, running: boolean): Figure {
  const { rpm, gradient } = place.bar
  if (running) return { value: inclineText(gradient), label: t('place.incline') }
  if (rpm === null) return { value: '', label: '' }
  if (rpm === 'beat') return { value: t('place.onBeat'), label: t('place.turns') }
  return { value: rpm[0] === rpm[1] ? String(rpm[0]) : `${String(rpm[0])}–${String(rpm[1])}`, label: t('place.turns') }
}

/** The interval's own times. */
export function timesLine({ bar }: Place): string {
  return t('class.chart.range', { from: clock(bar.start), to: clock(bar.start + bar.sec) })
}

export function positionWord({ bar }: Place): string {
  return bar.standing ? t('class.position.standing') : t('class.position.seated')
}

function paceSaid(place: Place, running: boolean): string {
  const { rpm, gradient } = place.bar
  if (running) return inclineText(gradient)
  if (rpm === null) return ''
  if (rpm === 'beat') return t('class.cadence.beat')
  return rpm[0] === rpm[1] ? t('place.turnsFixed', { value: rpm[0] }) : t('place.turnsSaid', { low: rpm[0], high: rpm[1] })
}

/** Everything the light and the chart say about the place, in one text. */
export function placeText(place: Place, at: number, total: number, running: boolean): string {
  const { bar, song } = place
  const bpm = knownBpm(place)
  const position = running ? '' : positionWord(place)
  return [
    t('place.of', { time: clock(Math.floor(at)), total: clock(total) }),
    place.partName,
    t('class.chart.zoneName', { zone: bar.zone, name: zoneName(bar.zone) }),
    paceSaid(place, running),
    position,
    bar.game === undefined ? '' : gameLabel(bar.game),
    bar.cue,
    t('place.leftSaid', { time: clock(place.left) }),
    timesLine(place),
    song === null ? '' : t('place.song', { title: song.title, artist: song.artist }),
    bpm === null ? '' : t('place.bpm', { bpm }),
  ]
    .filter((piece) => piece !== '')
    .join('. ')
}
