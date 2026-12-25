import { describeChange } from '../../api/classMessages'
import type { ClassMessage } from '../../api/classes'
import { useT } from '../../i18n/I18n'
import { Unanswered, type SongsWay } from './ChatRuns'

/** The class's requests with the backend's change summaries and the designer's notes, as plain text. */
export function ChatHistory({
  messages,
  numbers,
  openJobId,
  onView,
  onChangeSongs,
  onReload,
  songs,
}: {
  messages: ClassMessage[]
  onReload: () => void
  numbers: ReadonlyMap<string, number>
  openJobId: string | null
  onView: (revisionId: string) => void
  onChangeSongs: () => void
  songs: SongsWay
}) {
  const t = useT()
  const answered = new Set(
    messages.filter((m) => m.role === 'assistant' && m.jobId !== null).map((m) => m.jobId),
  )
  const unanswered = messages.filter(
    (m) => m.role === 'user' && m.jobId !== null && !answered.has(m.jobId) && m.jobId !== openJobId,
  )
  const latestUnanswered = unanswered.at(-1)?.seq
  if (messages.length === 0) {
    return <p className="muted">{t('class.chat.empty')}</p>
  }
  return (
    <ol className="chat__history" aria-label={t('class.chat.requests')}>
      {messages.map((m) => {
        if (m.role === 'user') {
          return (
            <li key={m.seq} className="chat__message chat__message--user">
              <p className="chat__who">{t('class.chat.youAsked')}</p>
              <p className="chat__text">{m.body}</p>
              {m.jobId !== null && !answered.has(m.jobId) && m.jobId !== openJobId ? (
                <Unanswered
                  message={m}
                  latest={m.seq === latestUnanswered}
                  songs={songs}
                  onChangeSongs={onChangeSongs}
                  onReload={onReload}
                />
              ) : null}
            </li>
          )
        }
        const lines = m.change === null ? [] : describeChange(m.change)
        const number = m.resultRevisionId === null ? undefined : numbers.get(m.resultRevisionId)
        return (
          <li key={m.seq} className="chat__message chat__message--answer">
            <p className="chat__who">
              {number === undefined
                ? t('class.chat.changed')
                : t('class.chat.changedVersion', { number })}
            </p>
            {lines.length > 0 ? (
              <ul className="chat__change">
                {lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : null}
            {m.change?.musicChanged === true && songs !== 'soundless' ? (
              <p className="chat__text">{t('class.chat.musicChanged')}</p>
            ) : null}
            {m.body ? (
              <p className="chat__text">
                <span className="muted">{t('class.chat.designerNote')} </span>
                {m.body}
              </p>
            ) : null}
            {m.resultRevisionId !== null && number !== undefined ? (
              <button
                type="button"
                className="button button--link"
                onClick={() => {
                  onView(m.resultRevisionId!)
                }}
              >
                {t('class.chat.viewVersion', { number })}
              </button>
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}
