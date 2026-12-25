import { useRef, useState } from 'react'
import type { Deleted } from '../../api/classes'
import { fillSongs } from '../../api/fillSongs'
import { pendingOf } from '../../lib/composer/driver'
import { resumePlaylist } from '../../api/resumePlaylist'
import type { ComposerFlag } from '../../hooks/composer/useComposerFlag'
import { useComposerDriver } from '../../hooks/composer/useComposerDriver'
import { usePendingMessages } from '../../hooks/composer/usePendingMessages'
import { useListActions } from '../../hooks/composer/useListActions'
import { useMusicSetup } from '../../hooks/composer/useMusicSetup'
import { NO_EXTRAS } from '../../api/readingExtras'
import { useClassStep } from '../../hooks/composer/useClassStep'
import { useReading } from '../../hooks/composer/useReading'
import { useSendMessage } from '../../hooks/composer/useSendMessage'
import { useSongsOfClass } from '../../hooks/composer/useSongsOfClass'
import { useRevision, type ClassData } from '../../hooks/useClassData'
import { useHandoff } from '../../hooks/useHandoff'
import { useTwoColumns } from '../../hooks/useTwoColumns'
import { useUseRevision } from '../../hooks/useUseRevision'
import { useT } from '../../i18n/I18n'
import { chatBlocked } from '../../lib/composer/chatBlocked_policy'
import { deriveChip } from '../../lib/composer/chip'
import { askOf, musicGate } from '../../lib/composer/musicGate'
import { SKETCH } from '../../lib/composer/workspaceKind'
import { recallRequest } from '../../lib/startRequest'
import { saysBlocked, type StepAsk } from '../../lib/composer/classStep_policy'
import type { ReadFailure } from '../../lib/readState'
import { requestOf } from '../../lib/requestReading'
import { notAskedOf } from '../../lib/notAsked'
import { Link } from '../../router/Router'
import { DeleteClass } from '../classes/DeleteClass'
import { useSaveFlow } from '../classes/useSaveFlow'
import { useSendToPlayer } from '../classes/useSendToPlayer'
import { ChatColumn } from './ChatColumn'
import { ClassColumn } from './ClassColumn'
import { MusicSetup } from './MusicSetup'
import { MoreMenu, MorePanel, type MoreSection } from './MoreMenu'
import { MowlSignIn } from '../connect/MowlSignIn'
import { ApproveSheet } from './ApproveSheet'
import { SaveArea } from './SaveArea'
import { StepAction } from './StepAction'
import { WorkspaceNotices } from './WorkspaceNotices'
import { WorkspaceTop } from './WorkspaceTop'
import { ReadFailed } from '../ReadFailed'

type Props = {
  classId: string
  data: ClassData
  reload: () => void
  /** The newest read of the class: with a `failure`, `data` is from before it. */
  read: { failure: ReadFailure | null; reading: boolean; behind: boolean; changed: () => void }
  onDeleted: (deleted: Deleted) => void
  /**
   * `composer_flow` for this user. `off`: a notice, no editing. `unknown` (the read failed): the
   * pending messages are not read, so nothing runs and nothing is sent until a retry says `on`.
   */
  flag: Exclude<ComposerFlag, 'loading'>
  onRetryFlag: () => void
}

/**
 * The class page of a composer class (ADR 0038 sections 8 and 10.2): the chat beside the class
 * and the web's one driver. On a phone the class comes first and one bar at the bottom holds the message
 * box and the class's next step (ADR 0043 section 3); from 1024 px the chat is on the left and the step
 * is in the title line.
 */
export function ComposerWorkspace({ classId, data, reload, read, onDeleted, flag, onRetryFlag }: Props) {
  const t = useT()
  const paused = flag === 'off'
  const unchecked = flag === 'unknown'
  const { summary, revisions, messages } = data
  const [chosen, setChosen] = useState<string | null>(null)
  const [more, setMore] = useState<MoreSection | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [fromHistory, setCanChange] = useState(true)
  // The class answer says it at load (#1484); the history's value only fills in where it does not.
  const canChange = summary.canChange ?? fromHistory
  const handoff = useHandoff(summary, reload)
  const reading = useReading(classId, summary.currentRevisionId)
  const stored = usePendingMessages(classId, summary, flag === 'on')
  const save = useSaveFlow(summary, reload)
  const player = useSendToPlayer(summary, reload)
  const { list, read: songList } = useSongsOfClass(classId, summary.songs)
  const currentOrigin = revisions.find((r) => r.id === summary.currentRevisionId)?.origin ?? null
  // The music question and Spotify gate the song search while it has not started for the current sketch.
  const decision = summary.composer.musicDecision
  const searchOpen =
    decision !== null &&
    currentOrigin === SKETCH &&
    (summary.composer.fill === null || summary.composer.fill.sketchRevisionId !== summary.currentRevisionId)
  // Confirmed, and the design needs MOWL (no music, or running): the class waits for it (ADR 0043 section 6).
  const designWaits = handoff.phase === 'refused' && handoff.refusal === 'needs_mowl'
  const music = useMusicSetup(searchOpen || designWaits)
  // The sketch whose song search the user asked for (ADR 0043 section 6: a class begun without MOWL never starts it itself).
  const [pressed, setPressed] = useState<string | null>(null)
  const begunWithout = summary.composer.begunWithoutMowl
  const gate = musicGate(decision, music.songs, searchOpen, {
    missing: music.mowlMissing,
    begunWithout,
    pressed: pressed !== null && pressed === summary.currentRevisionId,
  })
  const ask: StepAsk | null = designWaits ? (music.mowlMissing === null ? null : music.mowlMissing ? 'mowlForDesign' : 'design') : askOf(gate)
  const [connecting, setConnecting] = useState(false)
  const [moved, setMoved] = useState(false)
  const driver = useComposerDriver({
    summary,
    currentOrigin,
    messages: stored.messages,
    music: gate,
    press: begunWithout,
    reload,
    changed: read.changed,
    refreshMessages: stored.refresh,
    paused,
  })
  const viewingId = chosen !== null && revisions.some((r) => r.id === chosen) ? chosen : summary.currentRevisionId
  // The current version is read whatever is shown: what it does not do as asked is told before it is approved.
  const current = useRevision(classId, summary.currentRevisionId)
  const older = useRevision(classId, viewingId === summary.currentRevisionId ? null : viewingId)
  const shown = viewingId === summary.currentRevisionId ? current : older
  const viewing = revisions.find((r) => r.id === viewingId)
  const toCurrent = () => {
    setChosen(null)
  }
  const using = useUseRevision(classId, reload, toCurrent)
  const chip = deriveChip({ ...summary, currentOrigin })

  const sender = useSendMessage(classId, stored.news)
  const pending = pendingOf(stored.messages ?? [])
  const newest = stored.messages?.at(-1) ?? null
  const failed = newest?.status === 'failed' ? newest : null
  const running = summary.openJob !== null && (summary.openJob.state === 'queued' || summary.openJob.state === 'running')
  const request = requestOf(messages)
  const shownMessages = messages.filter((m) => m.seq !== request?.seq && (request === null || m.jobId !== request.jobId))
  const blocked = chatBlocked({ paused, unchecked, hasVersion: summary.currentRevisionId !== null, messagePending: pending !== null, canChange })

  const ready = chip.state === 'ready' && list !== null && list.status === 'waiting'
  // A waiting list shows its own designed class: that is what the approval covers.
  const segments = ready && list.preview != null ? list.preview.segments : shown.status === 'ready' ? shown.revision.segments : null
  const title = ready && list.preview != null ? list.preview.name : shown.status === 'ready' ? shown.revision.name : summary.title
  // What the version about to be approved or saved does not do as asked: its own reading, and the waiting list's.
  const notAsked = notAskedOf(current.status === 'ready' ? current.revision.interpretation : null, ready ? list.unmet : null)
  const actions = useListActions(classId, summary, list, { reload, changed: read.changed })
  const sketchId = summary.currentRevisionId
  const unreadList = songList.failure !== null && list === null ? songList : null
  const listUnread = unreadList !== null && summary.songs.state === 'waiting'
  const { step, sheet, press, ways } = useClassStep({
    summary,
    chip: chip.state,
    currentOrigin,
    list,
    listUnread,
    flag,
    stored,
    running,
    ask,
    onAsk: (asked) => {
      if (asked === 'find') setPressed(summary.currentRevisionId)
      else if (asked === 'design') handoff.retry()
      else setConnecting(true)
    },
    read: { ...read, retry: reload },
    onRetryFlag,
    sendAgain: sender.sendAgain,
    actions,
    save,
  })
  const stepSaysCheck = step.kind === 'approve' && step.wait === 'checkFailed'
  const wide = useTwoColumns()
  const stepButton = useRef<HTMLButtonElement>(null)
  const action = (
    <StepAction
      step={step}
      again={save.again === 'update'}
      onPress={press}
      ways={ways}
      error={sheet.state === 'closed' ? actions.approveError : null}
      buttonRef={stepButton}
      moved={moved}
    />
  )

  const below = (
    <>
      <WorkspaceNotices
        classId={classId}
        handoff={handoff}
        driver={driver}
        viewing={viewing}
        current={summary.currentRevisionNumber}
        busy={summary.openJob !== null}
        using={using}
        onUse={using.use}
        onBack={toCurrent}
        shown={shown}
        unreadList={unreadList}
        stored={stored}
        stepSaysCheck={stepSaysCheck}
        stepAsks={designWaits}
      />
      {designWaits && music.failure !== null ? <ReadFailed failure={music.failure} reading={music.reading} onRetry={music.refresh} /> : null}
      <MorePanel
        section={more}
        summary={summary}
        revisions={revisions}
        viewingId={viewingId}
        busy={summary.openJob !== null}
        player={player}
        onClose={() => {
          setMore(null)
        }}
        onReload={reload}
        onView={(id) => {
          setChosen(id)
          setMore(null)
        }}
        onCanChange={setCanChange}
      />
    </>
  )

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5" data-testid="composer-workspace">
      <p className="m-0">
        <Link to="/classes">{t('class.list.title')}</Link>
      </p>
      <WorkspaceTop classId={summary.id} flag={flag} onRetryFlag={onRetryFlag} stepSaysCheck={stepSaysCheck} read={read.failure === null || ways.reread === 'failed' ? null : { failure: read.failure, reading: read.reading }} save={save} player={player} onChanged={reload} />
      <DeleteClass
        summary={summary}
        open={deleting}
        onClose={() => {
          setDeleting(false)
        }}
        onDeleted={onDeleted}
        onReload={reload}
      />
      <MowlSignIn
        open={connecting}
        qr={music.mowlQr}
        again={false}
        note={t('connect.mowl.waits')}
        back={stepButton}
        onClose={() => {
          setConnecting(false)
        }}
        onConnected={() => {
          setConnecting(false)
          setMoved(true)
          music.refresh()
        }}
      />
      <ApproveSheet sheet={sheet} step={step} ways={ways} notAsked={notAsked} version={current} error={actions.approveError} opener={stepButton} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <section aria-label={t('cw.region.class')} className="order-1 min-w-0 lg:order-2" data-testid="cw-class">
          <ClassColumn
            summary={summary}
            title={title}
            chip={chip}
            segments={segments}
            songs={list?.songs ?? null}
            hasList={list !== null}
            attached={recallRequest(classId)?.playlists?.length ?? 0}
            currentOrigin={currentOrigin}
            menu={
              <MoreMenu
                summary={summary}
                player={player}
                current={viewingId === summary.currentRevisionId}
                deleting={deleting}
                onPick={setMore}
                onDelete={() => {
                  setDeleting(true)
                }}
              />
            }
            step={wide ? action : null}
            save={
              chip.state === 'ready' || listUnread ? null : (
                <SaveArea flow={save} step={step} chip={chip.state} currentOrigin={currentOrigin} differed={summary.composer.phase2 === 'differed'} notAsked={notAsked} version={current} />
              )
            }
            below={below}
            runningJob={running}
            canSwap={ready && !running && actions.asked === null}
            swapping={actions.asked === 'swapping'}
            onSwap={actions.onSwap}
            onFinished={reload}
            onFindAgain={() => {
              if (sketchId !== null) actions.run(() => fillSongs({ classId, sketchRevisionId: sketchId, retry: true }))
            }}
            onCreateAgain={() => {
              const jobId = list?.jobId ?? summary.songs.jobId
              if (jobId !== null) actions.run(() => resumePlaylist({ classId, listJobId: jobId }))
            }}
            actionError={actions.swapError ?? actions.act.error}
            actionBusy={actions.act.busy}
          />
        </section>
        <section aria-label={t('cw.region.chat')} className="order-2 min-w-0 lg:order-1" data-testid="cw-chat">
          <ChatColumn
            classId={classId}
            request={request}
            messages={shownMessages}
            numbers={new Map(revisions.map((r) => [r.id, r.number]))}
            items={handoff.phase === 'reading' ? null : (handoff.items ?? reading.items)}
            extras={handoff.phase === 'reading' ? NO_EXTRAS : handoff.items !== null ? handoff.extras : reading.extras}
            unread={
              // With no version yet `useHandoff` reads the same and says it itself.
              reading.failure !== null && reading.items === null && summary.currentRevisionId !== null ? (
                <ReadFailed failure={reading.failure} reading={reading.reading} onRetry={reading.retry} message={t('cw.readingFailed')} />
              ) : null
            }
            confirm={handoff.confirmation}
            music={
              searchOpen ? (
                <MusicSetup
                  classId={classId}
                  gate={gate}
                  decision={decision}
                  setup={music}
                  words={request?.body ?? recallRequest(classId)?.request ?? null}
                  pinned={reading.extras.pinnedSongs.length}
                  reload={reload}
                />
              ) : null
            }
            stored={{ pending, failed }}
            send={{ run: sender.send, busy: sender.busy, error: sender.error, sent: sender.sent }}
            blocked={blocked === null ? null : t(blocked)}
            blockedSaid={saysBlocked(step)}
            step={wide ? null : action}
            restore={failed === null ? null : { id: failed.messageId, text: failed.body }}
          />
        </section>
      </div>
    </div>
  )
}
