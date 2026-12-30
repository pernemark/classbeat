import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ApiError } from '../api/client'
import type { Listener } from '../api/deadline'
import { focusedControl, returnFocus } from '../lib/returnFocus'
import { useRouter } from '../router/Router'
import { ReauthPrompt, StepUpPrompt } from './GuardPrompts'
import { forgetNotDone, sayNotDone } from './notDone'
import { PromptLayer } from './PromptLayer'
import { PromptCancelled, GuardContext, type Asked, type GuardValue } from './prompts'
import { useSession } from './SessionContext'

type Kind = 'reauth' | 'stepup'

/** One prompt is for one action: the one it names. */
interface Prompt {
  id: number
  kind: Kind
  asked: Asked
  /** Throws when what asked is gone, and says that the action was not done. */
  still: () => void
  /** The user it was asked of. */
  user: string | null
  resolve: () => void
  reject: (reason: unknown) => void
  /** Gives the focus back: to `before`, which had it as the prompt opened, or else to what was pressed. */
  onLeave: (before: HTMLElement | null) => void
  /** The check was right, so the action goes on after the prompt has closed. */
  confirmed: boolean
  /** Resolves once it is over, however it ended. */
  settled: Promise<void>
}

const MAX_PROMPTS = 3

function kindOf(error: unknown): Kind | null {
  if (!(error instanceof ApiError) || error.status !== 403) return null
  return error.reason === 'reauth_required' ? 'reauth' : error.reason === 'stepup_required' ? 'stepup' : null
}

const nobody: Listener = () => undefined

/** The caller's listener for a request sent again: kept back when its own `still` or the guard's says so. */
function held(listener: Listener, still: () => void): Listener {
  return Object.assign(
    (late: boolean) => {
      listener(late)
    },
    {
      still: () => {
        listener.still?.()
        still()
      },
    },
  )
}

export function GuardProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Prompt | null>(null)
  const { session, refresh } = useSession()
  const { path } = useRouter()

  /** The prompt that is shown, or whose answer is being followed by the session read. */
  const open = useRef<Prompt | null>(null)
  const ids = useRef(0)
  const moves = useRef(0)
  const unmounted = useRef(false)
  const signedInAs = session?.user?.id ?? null
  const user = useRef(signedInAs)

  const end = useCallback((prompt: Prompt, reason?: unknown) => {
    open.current = null
    setPending(null)
    if (reason === undefined) prompt.resolve()
    else prompt.reject(reason)
  }, [])

  const sweep = useCallback(() => {
    const prompt = open.current
    if (prompt === null) return
    try {
      prompt.still()
    } catch (gone) {
      end(prompt, gone)
    }
  }, [end])

  // Another page: also for a part that both of them show. A layout effect, so that it comes before anything
  // the new page asks for as it opens.
  useLayoutEffect(() => {
    moves.current += 1
    sweep()
  }, [path, sweep])

  useEffect(() => {
    user.current = signedInAs
    forgetNotDone() // it names something of the last user's
    sweep()
  }, [signedInAs, sweep])

  useEffect(() => {
    unmounted.current = false
    return () => {
      unmounted.current = true
      if (open.current !== null) end(open.current, new PromptCancelled())
      forgetNotDone()
    }
  }, [end])

  const run = useCallback<GuardValue['run']>(
    async (asked, gone, task, listener = nobody) => {
      const from = moves.current
      const who = user.current
      const pressed = focusedControl()
      let told = false
      const still = () => {
        const same = who === null || who === user.current
        if (!unmounted.current && from === moves.current && !gone() && same) return
        if (!told && !unmounted.current && same) {
          sayNotDone(asked)
        }
        told = true
        throw new PromptCancelled()
      }
      const ask = (kind: Kind) => {
        const answer = new Promise<void>((resolve, reject) => {
          const settled = Promise.resolve().then(() => answer).catch(() => undefined)
          const onLeave = (before: HTMLElement | null) => {
            returnFocus(before ?? pressed, !prompt.confirmed)
          }
          const prompt: Prompt = { id: ++ids.current, kind, asked, still, user: who, resolve, reject, onLeave, confirmed: false, settled }
          open.current = prompt
          setPending(prompt)
        })
        return answer
      }
      let prompts = 0
      let mine = listener // the first time as it was pressed: it may need no confirmation at all
      for (;;) {
        try {
          return await task(mine)
        } catch (error) {
          const kind = kindOf(error)
          if (kind === null || prompts === MAX_PROMPTS) throw error
          still()
          if (open.current !== null) {
            // Another action is being confirmed. That may be enough for this one too: the server says.
            await open.current.settled
          } else {
            prompts += 1
            await ask(kind)
          }
          still()
          mine = held(listener, still)
        }
      }
    },
    [],
  )

  const finish = async (prompt: Prompt, done: boolean, failure?: ApiError) => {
    if (open.current !== prompt) {
      // The check was answered after its prompt had gone: the session is a new one, and nothing is sent.
      if (done) void refresh()
      return
    }
    if (!done) {
      end(prompt, failure ?? new PromptCancelled())
      return
    }
    prompt.confirmed = true
    setPending(null)
    // Bounded by the session read's deadline: with no answer the page stays as it is and the waiting
    // action still runs (the server decides), instead of never.
    const seen = await refresh()
    if (open.current !== prompt) return // gone meanwhile
    const other = prompt.user !== null && seen?.user != null && seen.user.id !== prompt.user
    end(prompt, other ? new PromptCancelled() : undefined)
  }

  const value = useMemo(() => ({ run, sweep }), [run, sweep])
  const Body = pending?.kind === 'reauth' ? ReauthPrompt : StepUpPrompt
  return (
    <GuardContext.Provider value={value}>
      {children}
      {pending ? (
        <PromptLayer key={pending.id} labelledBy="prompt-title" describedBy="prompt-what" onLeave={pending.onLeave}>
          <Body asked={pending.asked} onDone={(ok, failure) => void finish(pending, ok, failure)} />
        </PromptLayer>
      ) : null}
    </GuardContext.Provider>
  )
}
