import { lazy, Suspense, useState } from 'react'
import type { Deleted } from '../../api/classes'
import { classDesign } from '../../lib/classDesign'
import { DeleteClass } from './DeleteClass'
import { ChatPanel } from './ChatPanel'
import { StudioPanel } from '../studio/StudioPanel'
import { SpotifyEditorLink } from './SpotifyEditorLink'
import { useClassKind } from '../studio/useClassKind'
import { useStudioTimeline } from '../studio/useStudioTimeline'
import { ChangeMusic } from './ChangeMusic'
import { PlannedSongs } from './PlannedSongs'
import { DesignInPlace } from './DesignInPlace'
import { RideShown } from '../ride/rideShown'
import { UpgradeLink } from '../plans/UpgradeLink'
import { HandoffStatus } from './HandoffStatus'
import { HistoryPanel } from './HistoryPanel'
import { RequestBlock } from './RequestBlock'
import { PlanningView } from './PlanningView'
import { DesigningView } from './DesigningView'
import { useArriving } from '../../hooks/useArriving'
import { ClassReads } from './ClassReads'
import { readingOf, requestOf } from '../../lib/requestReading'
import { notAskedOf } from '../../lib/notAsked'
import { Workspace } from './Workspace'
import { ChangeSongs } from '../songs/ChangeSongs'
import { useClassPanels } from '../../hooks/useClassPanels'
import { usePartEdits } from '../../hooks/ride/usePartEdits'
import { ClassParts } from './ClassParts'
import type { ReadFailure } from '../../lib/readState'
import { useUseRevision } from '../../hooks/useUseRevision'
import { useApprovedSongs } from '../../hooks/useApprovedSongs'
import { useHandoff } from '../../hooks/useHandoff'
import { PlaylistLine } from './ClassNotes'
import { VersionNotices } from './VersionNotices'
import { JobNotice } from './JobNotice'
import { ClassHeader } from './ClassHeader'
import { UncertainWrite } from './UncertainWrite'
import { useSaveFlow } from './useSaveFlow'
import { useSendToPlayer } from './useSendToPlayer'
import { sendOf } from '../player/operations'
import { BeatOnePanel } from './BeatOnePanel'
import { RevisionView } from './RevisionView'
import { SwedebeatSection } from '../swedebeat/SwedebeatSection'
import { Notice } from '../forms'
import { UnknownNotice } from '../UnknownNotice'
import { useRevision, type ClassData } from '../../hooks/useClassData'
import { Link } from '../../router/Router'
import { useT } from '../../i18n/I18n'
import { versionLine as versionLineOf } from './versionLine'

// The undecided player sends load only for a user who has the player (`player.offered`).
const UncertainPlayer = lazy(() =>
  import('../player/UncertainPlayer').then((m) => ({ default: m.UncertainPlayer })),
)

export function ClassBody({
  classId,
  data,
  read,
  reload,
  onDeleted,
}: {
  classId: string
  data: ClassData
  /** The newest read of the class: with a `failure`, `data` is from before it. */
  read: { failure: ReadFailure | null; reading: boolean }
  reload: () => void
  onDeleted: (deleted: Deleted) => void
}) {
  const t = useT()
  const { summary, revisions, messages } = data
  const [chosen, setChosen] = useState<string | null>(null)
  const save = useSaveFlow(summary, reload)
  const player = useSendToPlayer(summary, reload)
  // A chosen version that is gone after a reload falls back to the current one.
  const viewingId = chosen !== null && revisions.some((r) => r.id === chosen) ? chosen : summary.currentRevisionId
  const version = useRevision(classId, viewingId)
  const current = viewingId === summary.currentRevisionId
  const edits = usePartEdits({ summary, version, current, read, beforeApproval: false, saving: save.mode !== null || save.action.busy, reload })
  const shown = edits.showing(version)
  const busy = summary.openJob !== null
  const [deleting, setDeleting] = useState(false)
  // Whether the class's history says Change it works (true until it says otherwise).
  const [fromHistory, setCanChange] = useState(true)
  // The class answer says it at load (#1484); the history's value only fills in where it does not.
  const canChange = summary.canChange ?? fromHistory
  // A studio class is found by its timeline; the summary's `studio` flag keeps the call off every
  // other class (#1173).
  const studioView = useStudioTimeline(classId, summary.currentRevisionId, summary.openJob === null, summary.studio)
  // A studio class's songs are the studio's own; the legacy song panels do not apply (#1119).
  const { kind, unread } = useClassKind(summary, studioView)
  const studio = kind === 'studio'
  // The legacy panels wait until the kind is known (a studio class has no legacy song list).
  const legacySongs = kind === 'other'
  const songs = useApprovedSongs(classId, summary, legacySongs)
  // A soundless class has no songs to change (#530).
  const canChangeSongs = legacySongs && !summary.soundless && summary.songs.state === 'approved' && summary.songs.revisionId !== null
  const handoff = useHandoff(summary, reload)
  const { design, planning, early } = classDesign(summary)
  const { tab, setTab, goTo, toSongs, asked, ask } = useClassPanels(summary.currentRevisionId === null && design === null ? 'chat' : 'class')
  const [designed, setDesigned] = useState(false)
  // The first design finished in front of the instructor: its chart takes the placeholder's place, once.
  const arriving = useArriving(summary)
  const { use, error: useError, doubt, upgrade: useUpgrade, busy: using } = useUseRevision(classId, reload, () => {
    setChosen(null)
  })

  const viewing = revisions.find((r) => r.id === viewingId)
  const answeredBy = messages.find((m) => m.resultRevisionId === viewingId && m.role === 'assistant')
  const request = requestOf(messages)
  const items = readingOf(shown.status === 'ready' ? shown.revision : null, handoff.items)
  const job = summary.openJob
  return (
    <div className={`mx-auto flex w-full flex-col gap-2 lg:gap-5 ${early === null ? 'max-w-6xl' : 'max-w-[88rem]'}`}>
      <p className="m-0 max-lg:-mt-3">
        <Link to="/classes">{t('class.list.title')}</Link>
      </p>
      <ClassHeader
        summary={summary}
        flow={save}
        player={player}
        viewingId={viewingId}
        versionNumber={viewing?.number ?? null}
        versionLine={shown.status === 'ready' ? versionLineOf(t, shown.revision) : null}
        canChangeSongs={canChangeSongs}
        notAsked={notAskedOf(shown.status === 'ready' && viewing?.isCurrent === true ? shown.revision.interpretation : null)}
        deleting={deleting}
        onGoTo={goTo}
        onDelete={() => {
          setDeleting(true)
        }}
        early={early}
      />
      <ClassReads classId={classId} hasVersion={summary.currentRevisionId !== null} idle={job === null} reload={reload} kind={unread} />
      <UncertainWrite classId={summary.id} version={save.version} onDecided={save.decided} onChanged={reload} />
      {player.offered ? (
        <Suspense fallback={null}>
          <UncertainPlayer
            keep={sendOf(summary.id)}
            version={player.version}
            onDecided={player.onDecided}
            onChanged={reload}
          />
        </Suspense>
      ) : null}
      <DeleteClass
        summary={summary}
        open={deleting}
        onClose={() => {
          setDeleting(false)
        }}
        onDeleted={onDeleted}
        onReload={reload}
      />
      {planning ? (
        <PlanningView
          request={request}
          items={items}
          extras={handoff.extras}
          confirm={handoff.confirmation}
          status={
            <>
              <HandoffStatus classId={classId} handoff={handoff} />
              {job !== null && job.kind !== 'interpret_request' ? <JobNotice job={job} /> : null}
              {useError ? <Notice kind="error">{useError}</Notice> : null}
              {job === null && items === null ? (
                <Notice>
                  {t('class.page.noVersion')} <Link to="/classes/new">{t('class.list.design')}</Link>
                </Notice>
              ) : null}
            </>
          }
        />
      ) : summary.currentRevisionId === null && design !== null ? (
        <DesigningView
          classId={classId}
          version={summary}
          items={items}
          design={
            <DesignInPlace
              key={design.id}
              jobId={design.id}
              onChanged={reload}
              onCompleted={(watched) => {
                setDesigned(true)
                arriving.expect(watched)
                reload()
              }}
            />
          }
        />
      ) : (
        <Workspace
          tab={tab}
          onTab={setTab}
          chat={
            <>
              <RequestBlock request={request} items={items} extras={handoff.extras} confirm={handoff.confirmation} />
              <ChatPanel
                summary={summary}
                revisions={revisions}
                messages={messages}
                canChange={canChange}
                studio={studio}
                waiting={kind !== 'detecting' ? null : studioView.status === 'failed' ? t('class.chat.kindUnread') : t('common.loading')}
                requestJobId={request?.jobId ?? null}
                onReload={reload}
                onView={setChosen}
                onChangeSongs={toSongs}
                asked={asked}
              />
            </>
          }
          work={
            <>
              <p role="status" className="sr-only">
                {designed && summary.currentRevisionId !== null ? t('ws.ready') : ''}
              </p>
              {design !== null ? (
                // The version's own chart is below: this card draws no second ride (#1665).
                <RideShown.Provider value={shown.status === 'ready'}>
                  <DesignInPlace
                    key={design.id}
                    jobId={design.id}
                    onChanged={reload}
                    onCompleted={() => {
                      setDesigned(true)
                      reload()
                    }}
                  />
                </RideShown.Provider>
              ) : null}
              <HandoffStatus classId={classId} handoff={handoff} />
              {job !== null && design === null && job.kind !== 'revise_draft' && job.kind !== 'interpret_request' ? (
                <JobNotice job={job} />
              ) : null}
              {useError ? doubt !== null ? <UnknownNotice checking={doubt === 'checking'}>{[useError]}</UnknownNotice> : <Notice kind="error">{useError}</Notice> : null}
              {useUpgrade ? <UpgradeLink /> : null}
              <VersionNotices
                viewing={viewing}
                current={summary.currentRevisionNumber}
                busy={busy}
                working={using}
                onUse={use}
                onBack={() => {
                  setChosen(null)
                }}
                shown={shown}
              />
              {shown.status === 'ready' ? (
                <RevisionView
                  revision={shown.revision}
                  pageTitle={summary.title}
                  musicChanged={!summary.soundless && answeredBy?.change?.musicChanged === true}
                  songs={songs}
                  classId={classId}
                  arrive={viewingId !== null && arriving.revisionId === viewingId}
                  onArrived={arriving.taken}
                  ghost={edits.ghost}
                  tools={
                    <ClassParts summary={summary} segments={shown.revision.segments} edits={edits} behind={save.showUpdate} toSongs={canChangeSongs ? toSongs : null} onAsk={canChange || studio ? ask : null} />
                  }
                />
              ) : null}
              <StudioPanel summary={summary} view={studioView} studioList={studio} />
              <SpotifyEditorLink summary={summary} />
              {shown.status === 'ready' ? <PlannedSongs segments={shown.revision.segments} songs={songs} /> : null}
              {summary.beatOne.available && viewingId === summary.currentRevisionId ? (
                <BeatOnePanel
                  key={summary.beatOne.revisionId ?? 'none'}
                  summary={summary}
                  busy={busy}
                  onReload={reload}
                />
              ) : null}
              {summary.playlist !== null ? <PlaylistLine playlist={summary.playlist} /> : null}
              {summary.sport === 'running' ? null : <SwedebeatSection summary={summary} onReload={reload} />}
              <ChangeMusic
                summary={summary}
                request={request?.body ?? null}
                canChangeSongs={canChangeSongs}
                onChangeSongs={toSongs}
              />
              {legacySongs ? <ChangeSongs summary={summary} /> : null}
              <div id="versions" className="scroll-mt-4">
                <HistoryPanel
                  classId={summary.id}
                  revisions={revisions}
                  viewingId={viewingId}
                  onView={setChosen}
                  onUse={use}
                  onCanChange={setCanChange}
                  busy={using || busy}
                />
              </div>
            </>
          }
        />
      )}
    </div>
  )
}
