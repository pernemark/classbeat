import { Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { useContext, useRef } from 'react'
import { useT } from '../../i18n/I18n'
import { knownBpm, placeAt } from '../../lib/ride/place_calc'
import { Button } from '../ui/button'
import { RideStateContext } from './rideContext'
import { useBeat } from './useBeat'
import { useStopWhenHidden } from './useStopWhenHidden'

/** Rehearse, and Hear the beat where the song at the place has a known tempo. */
export function RideControls() {
  const t = useT()
  const state = useContext(RideStateContext)
  const bpm = state === null ? null : knownBpm(placeAt(state.ride, state.at))
  const beat = useBeat(bpm)
  const row = useRef<HTMLDivElement>(null)
  useStopWhenHidden(row, beat.stop)
  if (state === null) return null
  return (
    <div ref={row} data-testid="ride-controls" className="flex flex-wrap gap-2">
      {/* Outlined: the screen's one black button is the class's next step. */}
      <Button variant="secondary" className="min-h-11 flex-1 sm:flex-none" onClick={state.toggle}>
        {state.from === null ? <Play aria-hidden="true" size={16} /> : <Pause aria-hidden="true" size={16} />}
        {state.from === null ? t('place.rehearse') : t('place.pause')}
      </Button>
      {bpm !== null || beat.state === 'on' ? (
        <Button variant="secondary" className="min-h-11 flex-1 sm:flex-none" aria-pressed={beat.state === 'on'} onClick={beat.press}>
          {beat.state === 'refused' ? <VolumeX aria-hidden="true" size={16} /> : <Volume2 aria-hidden="true" size={16} />}
          {beat.state === 'on' ? t('place.beatStop') : beat.state === 'refused' ? t('place.beatRefused') : t('place.beat')}
        </Button>
      ) : null}
    </div>
  )
}
