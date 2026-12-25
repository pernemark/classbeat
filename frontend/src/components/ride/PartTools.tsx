import { useContext } from 'react'
import type { DraftSegment } from '../../api/draftTypes'
import type { Song } from '../../api/songs'
import type { PartEdits } from '../../hooks/ride/usePartEdits'
import type { CatalogueKey } from '../../i18n/en'
import { useT } from '../../i18n/I18n'
import { zoneCount } from '../../lib/profile'
import { blocksOf, viewOf } from '../../lib/ride/part_model'
import type { NoControls } from '../../lib/ride/partMode_policy'
import type { Press } from '../../lib/ride/partEdit_policy'
import type { PartNames } from '../../lib/ride/partWords'
import { placeAt } from '../../lib/ride/place_calc'
import { askedFor, wished, wishOff, type PartWish } from '../../lib/ride/wish_policy'
import { Link } from '../../router/Router'
import { ReadFailed } from '../ReadFailed'
import { PartControls, type SongControl } from './PartControls'
import { PartOutcome } from './PartOutcome'
import { RideStateContext } from './rideContext'

const NONE: Record<NoControls, CatalogueKey> = {
  busy: 'part.off.busy',
  unread: 'part.off.unread',
  soundless: 'part.off.soundless',
  running: 'part.off.running',
  older: 'part.off.older',
  other: 'part.off.other',
  music_changed: 'editor.readonly.music_changed',
  mix_not_applied: 'editor.readonly.mix_not_applied',
}

/** The presses as a wish in the message box (`useWishBox`). */
export interface WishTools {
  wishes: readonly PartWish[]
  /** The sentence as it stands in the box; empty when there is none. */
  written: string
  /** Why the chat takes nothing now. */
  blocked: string | null
  press: (press: Press, names: PartNames) => void
}

/** A swap of the song at the place, where the page has one. */
export interface SongTools {
  /** `one`: the song itself; `all`: the way to the panel that changes songs. */
  kind: 'one' | 'all'
  busy: boolean
  press: (song: Song) => void
}

/**
 * Under Rehearse: the controls for the part at the place, as edits of the draft or as a wish, or one
 * sentence that says why there are none (ADR 0043 section 4, ADR 0042 section 4).
 */
export function PartTools({
  segments,
  edits,
  wish,
  song,
  behind,
  fineTune,
  onAsk,
}: {
  segments: readonly DraftSegment[]
  edits: PartEdits
  wish: WishTools | null
  song: SongTools | null
  behind: boolean
  /** The full editor's address. */
  fineTune: string
  onAsk: ((press: Press, names: PartNames) => void) | null
}) {
  const t = useT()
  const state = useContext(RideStateContext)
  if (state === null) return null
  const place = placeAt(state.ride, state.at)
  if (place === null) return null
  const { mode } = edits
  if (edits.unread !== null) {
    return <ReadFailed failure={edits.unread.failure} reading={edits.unread.reading} onRetry={edits.unread.retry} />
  }
  if (mode.kind === 'none') return null
  if (mode.kind === 'off' && mode.why !== 'busy' && mode.why !== 'unread') {
    return (
      <p className="m-0 text-[0.9375rem] text-muted" data-testid="part-off">
        {t(NONE[mode.why])}
      </p>
    )
  }
  const { part } = place
  const names: PartNames = { names: state.ride.partNames, starts: state.ride.partStarts }
  const next = names.names[part + 1] ?? null
  const songAt = place.song
  const songControl: SongControl | null =
    song === null || songAt === null
      ? null
      : {
          label: t(song.kind === 'one' ? 'part.song' : 'part.songs'),
          title: songAt.title,
          off: song.busy ? t('part.no.song', { why: t('part.no.swapping') }) : null,
          press: () => {
            song.press(songAt)
          },
        }
  const shared = { part, name: place.partName, next, song: songControl, running: state.running, quiet: state.from !== null }

  if (mode.kind === 'wish') {
    const own = viewOf(blocksOf(segments), part)
    if (wish === null || own === null) return null
    const view = wished(own, wish.wishes, part)
    return (
      <PartControls
        {...shared}
        view={view}
        asked={askedFor(wish.wishes, part)}
        said={wish.written}
        allOff={wish.blocked}
        offOf={(press) => wishOff(view, press, zoneCount(state.running))}
        onPress={(press) => {
          state.stop()
          wish.press(press, names)
        }}
      >
        <p role="status" className="m-0 text-sm text-muted" data-testid="wish-said">
          {wish.written === '' ? t('part.wish.hint') : t('part.wish.said', { sentence: wish.written })}
        </p>
      </PartControls>
    )
  }

  // While a job runs, or until the class is read, nothing can be changed, but its values stand.
  const view = (edits.blocks.length > 0 ? viewOf(edits.blocks, part) : null) ?? viewOf(blocksOf(segments), part)
  if (view === null) return null
  return (
    <PartControls
      {...shared}
      view={view}
      allOff={mode.kind === 'off' ? t(NONE[mode.why]) : null}
      offOf={edits.offOf}
      onPress={(press) => {
        state.stop()
        edits.press(press)
      }}
    >
      <PartOutcome
        edits={edits}
        names={names.names}
        behind={behind}
        onAsk={
          onAsk === null
            ? null
            : (press) => {
                onAsk(press, names)
              }
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm text-muted">
        <span>{next === null ? t('part.time.last') : t('part.time.next', { next })}</span>
        <Link to={fineTune} className="inline-flex min-h-11 items-center">
          {t('part.fineTune')}
        </Link>
      </div>
    </PartControls>
  )
}
