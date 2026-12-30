import { X } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { useT } from '../../i18n/I18n'
import { Button } from './button'

/**
 * A small toast of our own. The CSP allows no inline `<style>` (`style-src 'self'`, no nonce), and
 * sonner inserts one at import, so its toasts broke the policy on every page (#1578). This one is
 * styled by the bundled stylesheet only. One toast per id; a toast with the same id replaces it.
 */
export interface ToastAction {
  label: string
  onClick: () => void
}

interface ToastOptions {
  id?: string // a new toast without one
  duration?: number
  action?: ToastAction
}

interface Shown {
  id: string
  message: string
  action?: ToastAction
}

let shown: readonly Shown[] = []
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const listeners = new Set<() => void>()

function publish(next: readonly Shown[]): void {
  shown = next
  for (const listener of listeners) listener()
}

function dismiss(id: string): void {
  clearTimeout(timers.get(id))
  timers.delete(id)
  if (shown.some((s) => s.id === id)) publish(shown.filter((s) => s.id !== id))
}

let next = 0

function show(message: string, { id = `toast-${++next}`, duration, action }: ToastOptions = {}): void {
  clearTimeout(timers.get(id))
  publish([...shown.filter((s) => s.id !== id), { id, message, action }])
  if (duration !== undefined) {
    timers.set(
      id,
      setTimeout(() => {
        dismiss(id)
      }, duration),
    )
  }
}

/** Another text for a toast that is still shown, for example in the language that has arrived since. */
function reword(id: string, message: string): void {
  if (shown.some((s) => s.id === id && s.message !== message)) publish(shown.map((s) => (s.id === id ? { ...s, message } : s)))
}

export const toast = Object.assign(show, { dismiss, reword })

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Mount once near the root. */
export function Toaster() {
  const t = useT()
  const toasts = useSyncExternalStore(subscribe, () => shown, () => shown)
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[max(5rem,calc(var(--cb-foot-h)+0.75rem))] z-50 flex flex-col items-center gap-2 px-4">
      {toasts.map((s) => (
        <div
          key={s.id}
          data-testid="toast"
          className="pointer-events-auto flex w-full max-w-md flex-col gap-2 edge-control rounded-lg bg-surface p-3 text-text"
        >
          <p className="m-0">{s.message}</p>
          <div className="flex justify-end gap-2">
            {s.action ? (
              <Button
                variant="secondary"
                onClick={() => {
                  dismiss(s.id)
                  s.action?.onClick()
                }}
              >
                {s.action.label}
              </Button>
            ) : null}
            <Button
              variant="ghost"
              aria-label={t('dialog.close')}
              onClick={() => {
                dismiss(s.id)
              }}
            >
              <X aria-hidden="true" size={16} />
            </Button>
          </div>
        </div>
      ))}
    </div>
  )
}
