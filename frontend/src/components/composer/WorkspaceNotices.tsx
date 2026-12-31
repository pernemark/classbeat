import type { RevisionSummary } from '../../api/classes'
import type { SongList } from '../../api/songs'
import type { UnansweredStep, UnreadStep } from '../../hooks/composer/useComposerDriver'
import type { StoredMessages } from '../../hooks/composer/usePendingMessages'
import type { RevisionState } from '../../hooks/useClassData'
import type { useHandoff } from '../../hooks/useHandoff'
import type { Read } from '../../hooks/useRead'
import { useT } from '../../i18n/I18n'
import { HandoffStatus } from '../classes/HandoffStatus'
import { NotCurrent } from '../classes/ClassNotes'
import { ReadFailed } from '../ReadFailed'
import { TryAgain } from '../TryAgain'
import { NoticeIcon } from '../NoticeIcon'

function Failure({ children }: { children: string }) {
  return (
    <p className="notice" data-kind="error" role="alert">
      <NoticeIcon kind="error" />
      {children}
    </p>
  )
}

/** The notices under the composer class: the driver's, an older version's, and the reads that brought nothing. */
export function WorkspaceNotices(p: {
  classId: string
  handoff: ReturnType<typeof useHandoff>
  driver: { error: string | null; unread: UnreadStep | null; unanswered: UnansweredStep | null }
  viewing: RevisionSummary | undefined
  current: number | null
  /** The class has an open job. */
  busy: boolean
  using: { busy: boolean; error: string | null }
  onUse: (revision: RevisionSummary) => void
  onBack: () => void
  shown: RevisionState
  /** The waiting or approved list that could not be read, or null. */
  unreadList: Read<SongList> | null
  stored: StoredMessages
  /** The next step says that the stored messages could not be read. */
  stepSaysCheck: boolean
  /** The next step asks for what the hand-off stopped on (MOWL), so it is not said here as well. */
  stepAsks: boolean
}) {
  const t = useT()
  const { viewing, shown, unreadList, stored } = p
  return (
    <>
      {p.stepAsks ? null : <HandoffStatus classId={p.classId} handoff={p.handoff} />}
      {p.driver.error !== null ? <Failure>{p.driver.error}</Failure> : null}
      {p.driver.unread !== null ? <ReadFailed {...p.driver.unread} /> : null}
      {p.driver.unanswered !== null ? (
        <TryAgain sending={p.driver.unanswered.sending} onRetry={p.driver.unanswered.onRetry}>
          {t(`cw.lost.${p.driver.unanswered.kind}`)}
        </TryAgain>
      ) : null}
      {viewing !== undefined && !viewing.isCurrent ? (
        <NotCurrent
          viewing={viewing.number}
          current={p.current}
          busy={p.busy}
          working={p.using.busy}
          onUse={() => {
            p.onUse(viewing)
          }}
          onBack={p.onBack}
        />
      ) : null}
      {p.using.error !== null ? <Failure>{p.using.error}</Failure> : null}
      {shown.status === 'failed' ? (
        <ReadFailed failure={shown.failure} reading={shown.reading} onRetry={shown.retry} message={t('class.page.versionFailed')} />
      ) : null}
      {unreadList !== null && unreadList.failure !== null ? (
        <ReadFailed failure={unreadList.failure} reading={unreadList.reading} onRetry={unreadList.retry} message={t('songs.change.loadFailed')} />
      ) : null}
      {stored.failure !== null && !p.stepSaysCheck ? (
        // Anywhere else the driver would wait with nothing said.
        <ReadFailed failure={stored.failure} reading={stored.reading} onRetry={stored.refresh} message={t('cw.approve.checkFailed')} />
      ) : null}
    </>
  )
}
