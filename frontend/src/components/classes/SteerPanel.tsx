import { CircleAlert } from 'lucide-react'
import { useState } from 'react'
import { pendingReasonText } from '../../api/pendingReasons'
import { useComposerFlag } from '../../hooks/composer/useComposerFlag'
import { usePendingMessages } from '../../hooks/composer/usePendingMessages'
import { MAX_MESSAGE_CHARS, useSendMessage } from '../../hooks/composer/useSendMessage'
import { useT } from '../../i18n/I18n'
import type { CatalogueKey } from '../../i18n/en'
import { Notice } from '../forms'
import { ReadFailed } from '../ReadFailed'
import { Button } from '../ui/button'
import { Card } from '../ui/card'

const QUICK: readonly CatalogueKey[] = ['steer.chip.warmup', 'steer.chip.fewer', 'steer.chip.climb', 'steer.chip.easier']

/**
 * Steer the design while it runs (owner, 2026-11-28: "from here one should be able to send follow up
 * prompts"). A change is stored as a pending chat message (ADR 0038 section 8); the class page submits
 * it once the first version is there, so it becomes a revision. The server keeps one pending message
 * per class, so the next change can be added when this one has started. Needs `composer_flow` (the
 * pending-message API refuses `feature_off` without it): the panel is left out while the flag is off, and
 * the pending list is read only once the flag is known to be on (not while it loads). A flag or a list
 * that could not be read says so with "Try again"; the form stays, and the server refuses a second
 * waiting change by itself.
 */
export function SteerPanel({ classId, version }: { classId: string; version: unknown }) {
  const t = useT()
  const composer = useComposerFlag(true)
  const on = composer.flag === 'on'
  const pending = usePendingMessages(classId, version, on)
  const [text, setText] = useState('')
  const { send, busy, error } = useSendMessage(classId, pending.refresh)
  if (composer.failure !== null) return <ReadFailed failure={composer.failure} reading={composer.reading} onRetry={composer.retry} />
  if (!on) return null
  const messages = pending.messages ?? []
  const waiting = messages.some((m) => m.status === 'pending')
  const add = () => {
    void send(text).then((stored) => {
      if (stored) setText('')
    })
  }
  return (
    <Card className="flex flex-col gap-4 rounded-3xl p-6" data-testid="steer-panel">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 font-display text-2xl font-bold">{t('steer.title')}</h2>
        <p className="m-0 text-[0.9375rem] text-muted">{t('steer.intro')}</p>
      </div>
      {pending.failure !== null ? (
        <ReadFailed failure={pending.failure} reading={pending.reading} onRetry={pending.refresh} message={t('cw.approve.checkFailed')} />
      ) : null}
      {messages.length > 0 ? (
        <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
          {messages.map((m) => (
            <li
              key={m.messageId}
              className={`flex flex-col gap-0.5 rounded-xl px-3.5 py-3 ${m.status === 'pending' ? 'border-2 border-solid border-highlight bg-raised' : m.status === 'failed' ? 'border-[3px] border-solid border-text bg-raised' : 'bg-raised'}`}
            >
              <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-semibold">
                {m.status === 'failed' ? <CircleAlert aria-hidden="true" size={14} strokeWidth={2.5} /> : null}
                {m.status === 'pending' ? t('steer.waiting') : m.status === 'submitted' ? t('steer.started') : t('steer.failed')}
              </span>
              <span className="whitespace-pre-wrap break-words text-[0.9375rem]">{m.body}</span>
              {m.status === 'failed' ? <span className="text-[0.8125rem] text-muted">{pendingReasonText(m.reason)}</span> : null}
            </li>
          ))}
        </ol>
      ) : null}
      {waiting ? (
        <Notice>{t('steer.oneAtATime')}</Notice>
      ) : (
        <form
          className="flex flex-col gap-2.5"
          onSubmit={(event) => {
            event.preventDefault()
            add()
          }}
        >
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('steer.quick')}>
            {QUICK.map((key) => (
              <Button
                key={key}
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  const phrase = t(key)
                  setText((was) => (was.trim() === '' ? phrase : `${was.trim()}. ${phrase}`))
                }}
              >
                {t(key)}
              </Button>
            ))}
          </div>
          <label htmlFor="steer-text" className="font-semibold">
            {t('steer.label')}
          </label>
          <textarea
            id="steer-text"
            rows={3}
            value={text}
            maxLength={MAX_MESSAGE_CHARS}
            disabled={busy}
            placeholder={t('steer.placeholder')}
            className="font-sans edge-control rounded-md bg-surface p-3.5"
            onChange={(e) => {
              setText(e.target.value)
            }}
          />
          {error !== null ? <Notice kind="error">{error}</Notice> : null}
          <Button type="submit" disabled={busy || text.trim() === ''}>
            {t('steer.add')}
          </Button>
          <p className="m-0 text-[0.8125rem] text-muted">{t('steer.after')}</p>
        </form>
      )}
    </Card>
  )
}
