import { toast } from '../components/ui/toast'
import { t } from '../i18n/t'
import { onPageFree } from '../lib/modalLock'
import type { Asked } from './prompts'

// "Not carried out this time": what the guard says when the page or dialog that asked for an action went away.

const SHOWN_MS = 15_000
/**
 * The toasts are behind a prompt or dialog, `inert`, until it has gone, and a screen reader hears only what is
 * added to a region it already knows. So the message waits for that and a moment longer, and one message names
 * all the actions that ended together.
 */
const SETTLE_MS = 100

let missed: string[] = []
let ids: string[] = []
let count = 0
let timer: ReturnType<typeof setTimeout> | undefined
let unwait: (() => void) | undefined

function arm(): void {
  unwait?.()
  clearTimeout(timer)
  timer = setTimeout(() => {
    unwait = onPageFree(show, arm)
  }, SETTLE_MS)
}

function show(): void {
  if (missed.length === 0) return
  const id = `guard-not-done-${++count}`
  ids.push(id)
  toast(t('guard.notDone', { action: missed.join('; ') }), { id, duration: SHOWN_MS })
  missed = []
}

export function sayNotDone(asked: Asked): void {
  const action = t(asked.text, asked.params)
  if (!missed.includes(action)) missed.push(action)
  arm()
}

/** Somebody else, or nobody, is signed in now: the actions were the last user's. */
export function forgetNotDone(): void {
  missed = []
  clearTimeout(timer)
  unwait?.()
  for (const id of ids) toast.dismiss(id)
  ids = []
}
