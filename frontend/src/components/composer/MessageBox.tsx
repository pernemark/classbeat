import { ArrowRight, Plus } from 'lucide-react'
import { useRef, type FormEvent } from 'react'
import type { WishBoxFlow } from '../../hooks/composer/useWishBox'
import { useLayout } from '../../hooks/useLayout'
import { useT } from '../../i18n/I18n'
import { Notice } from '../forms'

/**
 * The message box of the chat (ADR 0038 section 10.2): the text, an add-music button that starts a
 * sentence about a song, and Send. Its text is the page's (`useWishBox`): the controls under the ride
 * write a wish in it. On a phone the box is in the page's bottom bar (`ClassBar`).
 */
export function MessageBox({
  box,
  onSend,
  busy,
  blocked,
  blockedSaid = false,
  error,
}: {
  box: Pick<WishBoxFlow, 'text' | 'type'>
  onSend: (text: string) => Promise<boolean>
  busy: boolean
  /** A sentence that says why nothing can be sent now, or null. */
  blocked: string | null
  /** The next step beside it says why: it is not said twice. */
  blockedSaid?: boolean
  error: string | null
}) {
  const t = useT()
  // A phone's box is too narrow for the long example: the short words are shown whole.
  const narrow = useLayout() === 'phone'
  const { text, type } = box
  const field = useRef<HTMLTextAreaElement>(null)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (blocked !== null || busy) return
    void onSend(text) // once it is stored the box is emptied by its owner (`useWishBox`)
  }
  const addMusic = () => {
    const phrase = t('cw.chat.addMusic.phrase')
    type((now) => (now.includes(phrase) ? now : now === '' ? phrase : `${now.trimEnd()} ${phrase}`))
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
            type(event.target.value)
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
