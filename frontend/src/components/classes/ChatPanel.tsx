import { useEffect, useRef, useState, type FormEvent } from 'react'
import { classReasonText, isStale } from '../../api/classMessages'
import type { ClassMessage, ClassSummary, RevisionSummary } from '../../api/classes'
import { connectedId } from '../../api/connections'
import { createReviseJob, isTerminal } from '../../api/jobs'
import { createStudioReviseJob } from '../../api/studioOutputs'
import { studioError } from '../../api/studioSongs'
import { useDoubtReload } from '../../hooks/useDoubtReload'
import { useStart } from '../../hooks/useStart'
import { useT } from '../../i18n/I18n'
import { Notice } from '../forms'
import { StartNotice } from '../StartNotice'
import { UpgradeLink } from '../plans/UpgradeLink'
import { ChatHistory } from './ChatHistory'
import { ReviseRun } from './ChatRuns'
import { PageHeading } from '../ui/page-heading'

export const MAX_REQUEST_CHARS = 2000

/** Characters the way the backend counts them (code points, not UTF-16 units). */
function length(value: string): number {
  return Array.from(value).length
}

/**
 * The Change it chat (ADR 0007 section 3): the history of requests with the backend's change
 * summaries and the designer's notes as plain text, the box, and the live progress of the
 * running change. The request names the revision the page shows as its base; the server refuses
 * with 409 `stale_base` when the class moved on, and then the page shows the reason and reloads.
 */
export function ChatPanel({
  summary,
  revisions,
  messages,
  canChange = true,
  studio = false,
  waiting = null,
  requestJobId = null,
  asked = null,
  onReload,
  onView,
  onChangeSongs,
}: {
  summary: ClassSummary
  revisions: RevisionSummary[]
  messages: ClassMessage[]
  /** False when the class history says Change it is not available (the server would refuse it). */
  canChange?: boolean
  /**
   * A studio class: its changes are `studio_revise` jobs on the SwedeBeat connection, and the
   * class history's `can_change` (false for these classes) does not apply.
   */
  studio?: boolean
  /** Why a change cannot be sent yet: it is not known whether this is a studio class. */
  waiting?: string | null
  /** The reading job of a class started from the start screen: its message is shown by the workspace, not here. */
  requestJobId?: string | null
  /** A change the instructor asks for here instead of making it on the ride: added after what is written, once. */
  asked?: { text: string } | null
  onReload: () => void
  onView: (revisionId: string) => void
  /** Opens the Change songs panel on the Class side. */
  onChangeSongs: () => void
}) {
  const t = useT()
  const [request, setRequest] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [taken, setTaken] = useState(asked)
  if (asked !== null && taken !== asked) {
    setTaken(asked)
    setRequest((now) => [now.trim(), asked.text].filter((part) => part !== '').join(' '))
  }
  useEffect(() => {
    if (asked !== null) field.current?.focus()
  }, [asked])
  const action = useStart()
  const numbers = new Map(revisions.map((r) => [r.id, r.number]))
  const running = summary.openJob
  const revising =
    (running?.kind === 'revise_draft' || running?.kind === 'studio_revise') && !isTerminal(running.state)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const text = request.trim()
    let invalid: string | null = null
    if (text === '') invalid = t('class.chat.writeSomething')
    else if (length(text) > MAX_REQUEST_CHARS) {
      invalid = t('class.chat.tooLong', { max: MAX_REQUEST_CHARS, count: length(text) })
    }
    setProblem(invalid)
    const base = summary.currentRevisionId
    if (invalid !== null || base === null) return
    void action.start({
      // One key for the changes of this class: the same request again gets the same job, and another one
      // after a press with no answer never becomes a second change.
      scope: `chat.${summary.id}`,
      button: t('class.chat.title'),
      about: studio ? 'swedebeat' : 'mowl',
      prepare: () => connectedId(studio ? 'swedebeat' : 'mowl'),
      task: (key, listener, connection) => {
        const input = { class_id: summary.id, base_revision_id: base, request: text }
        return studio
          ? createStudioReviseJob({ ...input, swedebeat_connection_id: connection }, key, listener)
          : createReviseJob({ ...input, mowl_connection_id: connection }, key, listener)
      },
      done: () => {
        // What was typed while the answer was awaited stays.
        setRequest((now) => (now.trim() === text ? '' : now))
        onReload()
      },
      describe: (error) => {
        if (isStale(error)) onReload()
        return studio ? studioError(error) : classReasonText(error)
      },
    })
  }
  useDoubtReload(action, onReload)

  // Before the first version there is nothing to change: the reading above takes corrections ("Anything to
  // correct?"), so no disabled form is shown here (owner, 2026-11-28), only the history when there is one.
  const noVersion = summary.currentRevisionId === null
  const shown = messages.filter((m) => requestJobId === null || m.jobId !== requestJobId)
  if (noVersion && shown.length === 0) return null
  const blocked =
    noVersion
      ? t('class.chat.noVersion')
      : waiting !== null && !revising
        ? waiting
        : !canChange && !studio
        ? t('class.chat.unavailable')
        : running !== null && !revising
          ? t('class.chat.busy')
          : null

  return (
    <section className="panel chat" aria-labelledby="chat-title">
      <PageHeading size="section" as="h2" titleId="chat-title" title={t('class.chat.title')} />
      <ChatHistory
        messages={shown}
        numbers={numbers}
        openJobId={running?.id ?? null}
        onView={onView}
        onChangeSongs={onChangeSongs}
        onReload={onReload}
        songs={
          // A running class has Change songs as cycling does (ADR 0018 Amendment 7).
          summary.soundless
            ? 'soundless'
            : summary.songs.state === 'approved' && summary.songs.revisionId !== null
            ? 'change'
            : summary.songs.state === 'none'
              ? 'own'
              : 'pending'
        }
      />
      {revising && running ? (
        <ReviseRun key={running.id} jobId={running.id} onFinished={onReload} />
      ) : null}
      {noVersion ? null : (
        <>
        {blocked !== null ? <Notice>{blocked}</Notice> : null}
        <form data-screen-only="" onSubmit={submit} noValidate aria-label={t('class.chat.form')}>
          {problem ? <Notice kind="error">{problem}</Notice> : null}
          {/* A change that runs says what became of the press. */}
          {revising ? null : <StartNotice start={action} classId={summary.id} />}
          {action.upgrade ? <UpgradeLink /> : null}
          <div className="field">
            <label htmlFor="change-request">{t('class.chat.label')}</label>
            <textarea
              id="change-request"
              ref={field}
              rows={3}
              value={request}
              disabled={blocked !== null || revising}
              onChange={(e) => {
                setRequest(e.target.value)
              }}
              aria-describedby="change-request-hint"
            />
            <p id="change-request-hint" className="field__hint">
              {t('class.chat.hint', { max: MAX_REQUEST_CHARS })}
            </p>
          </div>
          <button
            type="submit"
            className="button"
            disabled={action.busy || blocked !== null || revising}
          >
            {t('class.chat.title')}
          </button>
        </form>
        </>
      )}
    </section>
  )
}
