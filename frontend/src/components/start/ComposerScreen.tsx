import { ArrowRight, Shuffle } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import { createInterpretJob } from '../../api/interpret'
import { useLocale, useT } from '../../i18n/I18n'
import { AUTO_CYCLING, chooseSport, followText } from '../../lib/sportHint'
import { newIdempotencyKey } from '../../lib/submittedInput'
import { MAX_REQUEST, recallRequest, rememberRequest } from '../../lib/startRequest'
import { Link, useQuery, useRouter } from '../../router/Router'
import { Notice, useAction } from '../forms'
import { createError } from '../newclass/createError'
import { TextArea } from '../newclass/inputs'
import type { ReadySource } from '../newclass/SourceGate'
import { usePlanAllowance } from '../newclass/usePlanAllowance'
import { PlanNudge } from '../plans/PlanNudge'
import { UpgradeLink } from '../plans/UpgradeLink'
import { Button } from '../ui/button'
import { BriefFrame, BRIEF_AREA } from './BriefFrame'
import { composerInput, initialDraft, keptFromRequest, type ComposerRequest, type Sport } from './composerModel'
import { FrontPageNote } from './FrontPageNote'
import { handedText, useHanded, type Handed } from './handed'
import { MusicAsk } from './MusicAsk'
import { MusicTagRow } from './MusicTagRow'
import { PlanNotes } from './PlanNotes'
import { ReadWords } from './ReadWords'
import { StartLayout } from './StartLayout'
import { StartRide } from './StartRide'
import { useSketch } from './useSketch'
import { useWordsEdit } from './useWordsEdit'
import { attachedPlaylists, forSport, toggleNone, togglePlaylist, type PlaylistTag } from './musicTags'
import { SpotifyPrompt } from './SpotifyPrompt'
import { connectLater } from './connectLater'
import { composerSpotifyGate } from './composerSpotifyGate'
import { spotifyConnectionId, type SpotifyGate } from './spotifyGate'
import { pickSurprise } from './surprise'

/** What the composer needs to know: with no MOWL connection (ADR 0043 section 6) there is no playlist or mix. */
export type ComposerSource = Pick<ReadySource, 'playlists' | 'songs' | 'swedebeat'> & { connection: { id: string } | null }

export function withoutMowlSource(songs: ReadySource['songs']): ComposerSource {
  return { connection: null, playlists: [], songs, swedebeat: { kind: 'off' } }
}

/**
 * `/classes/new` with the `composer_flow` flag on (ADR 0038 section 10.1): the words in one card, then one row
 * with the sport select and the attached-music tags, then Start (#1655: it fits the first phone screen). The sport select (always: running is always available, #1544; it follows the words
 * until the instructor picks a sport, `lib/sportHint`), Surprise me and Start. Start sends an
 * `interpret_request` job and goes to the class. Nothing here is required but the words. The flag off keeps
 * `StartScreen`.
 */
export function ComposerScreen({ source, handed = null }: { source: ComposerSource; handed?: Handed | null }) {
  const t = useT()
  const { locale } = useLocale()
  const { navigate } = useRouter()
  const from = useQuery().get('from')
  const action = useAction()
  const { allowed, plan, classesLeft, settled } = usePlanAllowance()
  const offered = useMemo<PlaylistTag[]>(
    () => source.playlists.map((p) => ({ id: p.spotifyPlaylistId, name: p.name })),
    [source.playlists],
  )
  // A request kept for `from` (the "Try again" hand-off) wins over what another page handed over, which then stays kept for its day.
  const kept = useMemo(() => (from === null ? null : recallRequest(from)), [from])
  const used = kept === null ? handed : null
  const [draft] = useState(() =>
    initialDraft({
      kept,
      handedWords: handedText(t, used),
      offered,
      noMusicOffered: true, // "No music" is always a choice (#1543); running drops it below
    }),
  )
  const [request, setRequest] = useState(draft.request)
  // What the instructor picked. A running class has no "No music" yet (ADR 0018 Amendment 7), so it is hidden while running
  // but kept here: a flip back to cycling, by the words or by hand, brings it back (#1558).
  const [picked, setPicked] = useState(draft.tags)
  const [toggle, setToggle] = useState(draft.sport)
  const sport: Sport = toggle.sport
  const [problem, setProblem] = useState<string | null>(null)
  // The server refused for want of Spotify: the same prompt as the gate's, instead of an error.
  const [refusedForSpotify, setRefusedForSpotify] = useState<SpotifyGate['need'] | null>(null)
  const running = sport === 'running'
  const tags = forSport(picked, running)
  const noMusicOffered = !running
  const promptRef = useRef<HTMLTextAreaElement>(null)
  // One key per distinct request: a repeated click or a retry after a lost answer returns the same job.
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null)
  const spotify = spotifyConnectionId(source.songs)
  // Songs need Spotify, but the composer asks about the music after the sketch (ADR 0038 amendment of
  // 2026-11-24): a request with the music left open is not blocked, it only says so. Attached playlists still are.
  const { gate, songsLater } = composerSpotifyGate(source.songs, source.swedebeat, tags, running, source.connection === null)

  useHanded(used, promptRef, gate?.blocking === true)

  const start = (text: string) => {
    const words = text.trim()
    if (words === '') {
      setProblem(t('start.error.empty'))
      return
    }
    if (gate?.blocking) return
    setProblem(null)
    setRefusedForSpotify(null)
    const sent: ComposerRequest = {
      words,
      mowlConnectionId: source.connection?.id ?? null,
      spotifyConnectionId: spotify,
      tags,
      sport,
      sportByHand: toggle.manual,
    }
    const input = composerInput(sent)
    const fingerprint = JSON.stringify(input)
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: newIdempotencyKey() }
    const key = attempt.current.key
    void action.run(
      async () => {
        const job = await createInterpretJob(input, key)
        rememberRequest(job.classId, keptFromRequest(sent))
        navigate(`/classes/${job.classId}`)
      },
      (error) => {
        if (error instanceof ApiError && error.reason === 'needs_spotify') setRefusedForSpotify('connect')
        if (error instanceof ApiError && error.reason === 'song_picking_unavailable') setRefusedForSpotify('unavailable')
        return createError(t, error)
      },
    )
  }
  // "Surprise me" is offered only while the box is empty, so that it never hides or replaces words of the
  // instructor's own (#1662). It starts at once, as if its words had been typed. The button goes away with
  // the empty box; focus stays beside Start, not in the box, which would open a phone's keyboard.
  const actions = useRef<HTMLDivElement>(null)
  const surprise = () => {
    const words = pickSurprise(locale, allowed?.maxMinutes ?? null, sport)
    setRequest(words)
    actions.current?.focus({ preventScroll: true })
    start(words)
  }
  // While the instructor types, the select follows the words; a sport picked by hand stays (#1544).
  const typed = (text: string) => {
    setRequest(text)
    setToggle((held) => followText(held, text))
  }

  const maxMinutes = allowed?.maxMinutes ?? null
  const sketch = useSketch(request, sport, maxMinutes)
  const edit = useWordsEdit(request, promptRef, typed, () => {
    setToggle(AUTO_CYCLING)
  })
  // Asked while neither the words nor the tags name any music (#1662).
  const musicOpen =
    sketch !== null && sketch.music !== 'named' && tags.kind === 'playlists' && attachedPlaylists(tags).length === 0

  const shown = problem ?? (refusedForSpotify !== null ? null : action.error)
  const later = connectLater({
    mowl: source.connection !== null,
    songs: source.songs,
    running,
    noMusic: tags.kind === 'none',
    stopped: gate !== null || refusedForSpotify !== null,
  })
  const busy = action.busy || gate?.blocking === true
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        start(request)
      }}
      noValidate
      aria-label={t('start.formLabel')}
    >
      <StartLayout
        ride={<StartRide sketch={sketch} edit={edit} maxMinutes={maxMinutes} />}
        top={
          <>
          <BriefFrame>
            <TextArea
              ref={promptRef}
              label={t('start.prompt.label')}
              placeholder={t('start.prompt.placeholder')}
              rows={3}
              maxLength={MAX_REQUEST}
              value={request}
              className={BRIEF_AREA}
              onChange={(e) => {
                typed(e.target.value)
              }}
            />
          </BriefFrame>
          <FrontPageNote handed={used} words={request} box={promptRef} onClear={() => { typed('') }} />
          <ReadWords sketch={sketch} edit={edit} maxMinutes={maxMinutes} />
          <div className="flex min-w-0 flex-col gap-2">
            <MusicTagRow
              lead={
                <select
                  aria-label={t('newclass.sport')}
                  value={sport}
                  onChange={(e) => {
                    const next: Sport = e.target.value === 'running' ? 'running' : 'cycling'
                    setToggle(chooseSport(next))
                  }}
                  className="min-h-11 cursor-pointer edge-control rounded-md bg-bg px-4 text-[0.9375rem] text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <option value="cycling">{t('newclass.sport.cycling')}</option>
                  <option value="running">{t('newclass.sport.running')}</option>
                </select>
              }
              offered={offered}
              none={source.connection === null ? 'connect.mowl.playlists' : undefined}
              tags={tags}
              noMusicOffered={noMusicOffered}
              onTogglePlaylist={(tag) => {
                setPicked(togglePlaylist(tags, tag))
              }}
              onToggleNone={() => {
                setPicked(toggleNone(tags))
              }}
            />
            {musicOpen ? (
              <MusicAsk
                edit={edit}
                saidNone={sketch.music === 'none'}
                {...(noMusicOffered
                  ? {
                      onNone: () => {
                        setPicked(toggleNone(tags))
                      },
                    }
                  : {})}
              />
            ) : null}
            {gate !== null ? (
              <SpotifyPrompt need={gate.need} soundless={noMusicOffered} />
            ) : refusedForSpotify !== null ? (
              <SpotifyPrompt need={refusedForSpotify} soundless={noMusicOffered} />
            ) : songsLater ? (
              <Notice>{t('composer.spotify.later')}</Notice>
            ) : null}
          </div>
          {shown ? <Notice kind="error">{shown}</Notice> : null}
          {problem === null && action.upgrade ? <UpgradeLink /> : null}
          <div ref={actions} tabIndex={-1} className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy} className="min-h-14 px-8 text-[1.0625rem] font-bold">
              {t('composer.start')}
              <ArrowRight aria-hidden="true" size={16} />
            </Button>
            {request.trim() === '' ? (
              <Button variant="secondary" disabled={busy} onClick={surprise}>
                <Shuffle aria-hidden="true" size={16} />
                {t('composer.surprise')}
              </Button>
            ) : null}
            {/* Under Start on a phone and beside it on a wide screen: the ride stays on the first screen. */}
            {later === null ? null : <p className="-my-1.5 basis-full text-[0.8125rem] leading-tight text-muted lg:my-0 lg:min-w-0 lg:flex-1 lg:basis-0">{t(later)}</p>}
          </div>
          </>
        }
      >
        <PlanNotes classesLeft={classesLeft} allowed={allowed} settled={settled} />
        <PlanNudge trigger="low" plan={plan} />
        <p className="m-0 text-[0.875rem] text-muted">
          {t('composer.note')} <Link to="/classes/new/advanced">{t('composer.advanced')}</Link>
        </p>
      </StartLayout>
    </form>
  )
}
