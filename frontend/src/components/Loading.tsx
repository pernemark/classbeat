import { useEffect, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react'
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

const useSlowWrite = () => useSyncExternalStore(subscribeSlow, isSlow, () => false)

/** For writes, in the dialogs and the page frame: the line while a request is counted (`api/slow.ts`). */
export function SlowWrite({ className }: { className?: string }) {
  const slow = useSlowWrite()
  return slow ? <SlowLine className={className} /> : null
}

/**
 * The page frame's header with the line right under it, covering none of it. While the line is there the
 * header stays in view, also one that otherwise scrolls away, so the line is seen from anywhere on the page.
 */
export function SlowUnder({ children }: { children: ReactNode }) {
  const slow = useSlowWrite()
  return (
    <div data-frame-top className={slow ? 'sticky top-0 z-20' : 'contents'}>
      {children}
      <SlowWrite className="pointer-events-none absolute inset-x-0 top-full border-b border-line bg-bg px-4 py-px text-center text-sm" />
    </div>
  )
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
