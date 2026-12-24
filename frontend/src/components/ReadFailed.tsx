import { useLayoutEffect, useRef } from 'react'
import { useT } from '../i18n/I18n'
import type { ReadFailure } from '../lib/readState'
import { Notice } from './forms'
import { Button } from './ui/button'

interface Props {
  failure: ReadFailure
  /** The retry is open: the box and the button stay where they are, so nothing moves and focus stays. */
  reading?: boolean
  onRetry: () => void
  /** What to say when the read failed; an unanswered one always says that no answer came. */
  message?: string
  /** A change went through and only the read after it brought nothing: say that, never that it failed. */
  stale?: boolean
}

/**
 * The place of something that could not be read: why, and "Try again". The text is an alert, taken
 * out while the retry is open, so a second failure is announced again. When the content arrives and
 * takes this box's place while it holds the focus, the focus goes to what contained it.
 */
export function ReadFailed({ failure, reading = false, onRetry, message, stale = false }: Props) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const node = box.current
    return () => {
      if (node === null || !node.contains(document.activeElement)) return
      const parent = node.parentElement
      queueMicrotask(() => {
        if (node.isConnected) return
        const target = parent?.isConnected ? parent : document.getElementById('main-content')
        if (target === null) return
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
        target.focus({ preventScroll: true })
      })
    }
  }, [])

  return (
    <div ref={box} className="flex flex-col items-start gap-2" data-testid="read-failed">
      {reading ? (
        <Notice key="reading">{t('common.loading')}</Notice>
      ) : (
        <Notice key="failed" kind="error">
          {stale ? t('read.stale') : failure === 'unanswered' ? t('error.noAnswer') : (message ?? t('read.failed'))}
        </Notice>
      )}
      <Button
        variant="secondary"
        aria-disabled={reading}
        className="aria-disabled:opacity-50"
        onClick={() => {
          if (!reading) onRetry()
        }}
      >
        {t('common.tryAgain')}
      </Button>
    </div>
  )
}
