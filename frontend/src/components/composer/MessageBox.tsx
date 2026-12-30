import { ArrowRight, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLayout } from '../../hooks/useLayout'
import { useT } from '../../i18n/I18n'
import { Notice } from '../forms'

/**
 * The message box of the chat (ADR 0038 section 10.2): the text, an add-music button that starts a
 * sentence about a song, and Send. A refused message's text comes back through `restore`, once per
 * message, and only into an empty box. On a phone the box is in the page's bottom bar (`ClassBar`).
 */
export function MessageBox({
  onSend,
  busy,
  blocked,
  blockedSaid = false,
  error,
  restore,
  sent = null,
}: {
  onSend: (text: string) => Promise<boolean>
  busy: boolean
  /** A sentence that says why nothing can be sent now, or null. */
  blocked: string | null
  /** The next step beside it says why: it is not said twice. */
  blockedSaid?: boolean
  error: string | null
  /** The text of a message that was refused and has not been put back yet. */
  restore: { id: string; text: string } | null
  /** The last message stored: one sent again from the next step leaves the box, unless it was edited since. */
  sent?: { id: string; text: string } | null
}) {
  const t = useT()
  // A phone's box is too narrow for the long example: the short words are shown whole.
  const narrow = useLayout() === 'phone'
  const [text, setText] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const restored = useRef<string | null>(null)
  useEffect(() => {
    if (restore === null || restored.current === restore.id) return
    restored.current = restore.id
    // The text comes back only into an empty box: what the user is typing is never overwritten.
    setText((now) => (now.trim() === '' ? restore.text : now))
  }, [restore])
  const [seen, setSeen] = useState(sent)
  if (sent !== seen) {
    setSeen(sent)
    if (sent !== null && text.trim() === sent.text) setText('')
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (blocked !== null || busy) return
    void onSend(text).then((sent) => {
      if (sent) setText('')
    })
  }
  const addMusic = () => {
    const phrase = t('cw.chat.addMusic.phrase')
    setText((now) => (now.includes(phrase) ? now : now === '' ? phrase : `${now.trimEnd()} ${phrase}`))
    field.current?.focus()
  }
  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={t('cw.chat.form')}
      data-testid="message-box"
      className="flex min-w-0 flex-1 flex-col gap-2 border-line bg-surface lg:border-t lg:pt-4"
    >
      {error !== null ? <Notice kind="error">{error}</Notice> : null}
      {blocked !== null && !blockedSaid ? <p className="m-0 text-sm text-muted">{blocked}</p> : null}
      <div className="flex flex-wrap items-end justify-end gap-2">
        <label htmlFor="cw-message" className="sr-only">
          {t('cw.chat.label')}
        </label>
        <textarea
          id="cw-message"
          ref={field}
          rows={2}
          value={text}
          placeholder={t(narrow ? 'cw.chat.placeholder.short' : 'cw.chat.placeholder')}
          onChange={(event) => {
            setText(event.target.value)
          }}
          className="min-h-[3.25rem] min-w-[min(8rem,35vw)] flex-1 resize-none edge-control rounded-md bg-bg px-3 py-3 font-sans text-[0.9375rem] text-text"
        />
        <button
          type="button"
          aria-label={t('cw.chat.addMusic')}
          onClick={addMusic}
          className="inline-flex size-[min(3rem,48px)] shrink-0 cursor-pointer items-center justify-center edge-control rounded-md bg-surface text-action-outline hover:bg-raised"
        >
          <Plus aria-hidden="true" size={18} strokeWidth={2.2} />
        </button>
        <button
          type="submit"
          aria-label={t('cw.chat.send')}
          disabled={busy || blocked !== null}
          className="inline-flex size-[min(3rem,48px)] shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-action-solid text-on-action-solid enabled:hover:bg-action-hover disabled:cursor-not-allowed disabled:bg-raised disabled:text-muted"
        >
          <ArrowRight aria-hidden="true" size={18} strokeWidth={2.2} />
        </button>
      </div>
    </form>
  )
}
