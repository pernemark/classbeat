import { useEffect, useState, useSyncExternalStore, type ComponentProps } from 'react'
import { isSlow, SLOW_AFTER_MS, subscribeSlow } from '../api/slow'
import { useT } from '../i18n/I18n'
import { cn } from '../lib/cn'

/** The one quiet line, no notice box (ADR 0043). */
function SlowLine({ className }: { className?: string }) {
  const t = useT()
  return (
    <p role="status" className={cn('m-0 text-muted', className)}>
      {t('common.slow')}
    </p>
  )
}

/** For writes, in the page frame and in the dialogs: the line while a request is counted (`api/slow.ts`). */
export function SlowWrite({ className }: { className?: string }) {
  const slow = useSyncExternalStore(subscribeSlow, isSlow, () => false)
  return slow ? <SlowLine className={className} /> : null
}

/** Mounted for as long as a read waits: the line comes after the threshold. */
export function SlowRead() {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => {
      setSlow(true)
    }, SLOW_AFTER_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [])
  return slow ? <SlowLine /> : null
}

/** A read's loading paragraph: "Loading" (or `children`), and under it the line when it takes long. */
export function Loading({ children, ...props }: ComponentProps<'p'>) {
  const t = useT()
  return (
    <>
      <p {...props}>{children ?? t('common.loading')}</p>
      <SlowRead />
    </>
  )
}
