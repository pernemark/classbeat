import { createContext, useCallback, useContext, useLayoutEffect, useRef } from 'react'
import type { Listener } from '../api/deadline'
import type { CatalogueKey } from '../i18n/en'
import type { Params } from '../i18n/t'
import { neutralize } from '../router/paths'

/** The action was not confirmed: the user closed the prompt, or what asked for the action is gone. Nothing was sent. */
export class PromptCancelled extends Error {
  constructor() {
    super('cancelled')
    this.name = 'PromptCancelled'
  }
}

/**
 * What is confirmed, in the words of the code that asks: a text of the catalogue that starts with a verb. The
 * prompt shows it and its button says it. `params` are names (a passkey, an address), shown as plain text.
 */
export interface Asked {
  text: CatalogueKey
  params?: Params
  /** It takes something away that the user has: the prompt's button is then the `danger` one (ADR 0043 section 2). */
  destructive?: boolean
}

/**
 * Runs `task`; when the server answers `reauth_required` or `stepup_required`, asks the user (password,
 * provider or code), then runs it again. `task` hands the listener it gets to its request, or its `still` to a
 * request that has no listener: after a confirmation it keeps the request back when the asker is gone.
 * `listener` is the caller's own (`useWrite`).
 */
export type Guard = <T>(asked: Asked, task: (listener: Listener) => Promise<T>, listener?: Listener) => Promise<T>

export interface GuardValue {
  /** `gone`: what asked is not on the page any more. */
  run: <T>(asked: Asked, gone: () => boolean, task: (listener: Listener) => Promise<T>, listener?: Listener) => Promise<T>
  /** Something that may have asked went away: a prompt nobody waits for any more closes. */
  sweep: () => void
}

export const GuardContext = createContext<GuardValue | null>(null)

/**
 * The guard for one part of the page. A confirmation belongs to what asked for it: when this component goes
 * away, the page changes, or `shown` turns false (a dialog that stays mounted while it is closed), the prompt
 * closes or does not open, and nothing more is sent. A request that needs no confirmation is not affected: it
 * was sent at the press, and goes out also when the user leaves meanwhile.
 */
export function useGuard(shown = true): Guard {
  const value = useContext(GuardContext)
  if (value === null) throw new Error('useGuard needs a GuardProvider')
  const { run, sweep } = value
  const here = useRef(true)
  const closed = useRef(0)

  // Layout effects: over at once, not only after the next page has been drawn.
  useLayoutEffect(() => {
    here.current = true
    return () => {
      here.current = false
      sweep()
    }
  }, [sweep])
  useLayoutEffect(() => {
    if (shown) return
    closed.current += 1
    sweep()
  }, [shown, sweep])

  return useCallback<Guard>(
    (asked, task, listener) => {
      const at = closed.current
      return run(asked, () => !here.current || at !== closed.current, task, listener)
    },
    [run],
  )
}

/**
 * Appended to the return address of a provider re-authentication; AccountPage shows the hint.
 * The fragment is kept, so the Account tab the user was on (`#data`) is the one they come back to.
 */
export function reauthReturnTo(path: string, search: string, hash = ''): string {
  const params = new URLSearchParams(search)
  params.set('oauth', 'reauthed')
  // Language-neutral like every return_to: the prefix is added when it is followed (ADR 0027 section 4).
  return `${neutralize(path)}?${params.toString()}${hash}`
}

