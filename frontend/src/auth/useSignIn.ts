import { useCallback, useRef, useState } from 'react'
import type { SessionState } from '../api/auth'
import type { Listener } from '../api/deadline'
import { useWrite, type Sent } from '../hooks/useWrite'
import {
  finishPasskey,
  passkeyErrorMessage,
  pickPasskey,
  type PickedPasskey,
  type SignInOutcome,
} from './passkeyCeremony'
import { setPhoneSignIn } from './phoneSignIn'
import { useSession } from './SessionContext'
import { useSessionLook } from './useSessionLook'

/** Goes on as signed in; `seen` is the new session where it is already known. */
type Arrive = (role: string, seen?: SessionState) => Promise<void>

interface Extra {
  crossPlatform?: boolean
  /** What the request carried is used up (a captcha token). */
  spent?: () => void
  describe?: (error: unknown) => string | null
}

/**
 * The one sign-in of the sign-in page: password, passkey button and passkey autofill share it, so two
 * are never open at once. When no answer comes, the session is read before anything is offered: a new
 * one means that it went through, none that another try is right (the server keeps at most a session
 * nobody holds, `api/sessionWrites.ts`), and one that cannot be read keeps the form shut.
 */
export function useSignIn(arrive: Arrive) {
  const { session, refresh } = useSession()
  const write = useWrite({ repeat: true })
  const { verdict, look, forget } = useSessionLook<'not'>()
  const [button, setButton] = useState<'idle' | 'prompt' | 'sent'>('idle')
  const find = useRef<() => void>(() => undefined)
  const before = session?.session?.id ?? null
  const looking = verdict === 'checking' || verdict === 'unread'
  const { send: sendWrite, run } = write

  const send = useCallback(
    async (
      task: (listener: Listener) => Promise<{ role: string }>,
      { crossPlatform = false, spent, describe }: Extra = {},
    ): Promise<Sent> => {
      if (looking) return 'shut'
      const go = async (role: string, seen?: SessionState) => {
        // Only the browser's exact "cross-platform" counts (ADR 0019, owner question 4).
        setPhoneSignIn(crossPlatform)
        await arrive(role, seen)
      }
      const search = () => {
        void look((seen) => {
          if (seen.user === null || seen.session === null || seen.session.id === before) return 'not'
          void go(seen.session.adminPendingMfa ? 'admin' : seen.user.role, seen)
          return 'checking' // until the page has gone on
        })
      }
      const sent = await sendWrite(task, {
        done: async ({ role }) => {
          forget()
          await go(role)
        },
        stale: (settled) => {
          // The page was left (a newer sign-in would have dropped this one): the browser may be signed in now.
          if (settled !== null) setPhoneSignIn(crossPlatform)
          void refresh({ newSession: settled !== null })
        },
        spent,
        unknown: () => {
          find.current = search
          search()
        },
        describe,
      })
      if (sent === 'refused') forget()
      return sent
    },
    [arrive, before, forget, look, looking, refresh, sendWrite],
  )

  const sendPasskey = (picked: PickedPasskey, describe: Extra['describe']) =>
    send((listener): Promise<SignInOutcome> => finishPasskey(picked, listener), {
      crossPlatform: picked.got.crossPlatform,
      describe,
    })

  /** The button. The browser's dialog waits for the user, who may take any time. */
  const passkey = async () => {
    setButton('prompt')
    try {
      const picked = await run(() => pickPasskey(), passkeyErrorMessage)
      if (picked === undefined) return
      setButton('sent')
      await sendPasskey(picked, passkeyErrorMessage)
    } finally {
      setButton('idle')
    }
  }

  /** The autofill's choice: a refusal is thrown to it, because most are not worth a message. */
  const autofill = async (picked: PickedPasskey): Promise<Sent> => {
    let refusal: unknown
    const sent = await sendPasskey(picked, (error) => {
      refusal = error
      return null
    })
    if (sent === 'refused') throw refusal
    return sent
  }

  const busy = write.busy || looking || button === 'prompt'
  return {
    busy,
    error: write.error,
    clear: write.clear,
    /** What is known about a sign-in with no answer. */
    verdict: write.unknown ? verdict : null,
    lookAgain: () => {
      find.current()
    },
    send,
    passkey,
    autofill,
    /** The button's own ceremony runs, and the browser allows only one at a time. */
    autofillPaused: button !== 'idle',
    /** For autofill: says why it stopped, unless a sign-in is open that has its own to say. */
    fail: (error: unknown) => {
      if (busy) return
      void run(async () => {
        await Promise.reject(error instanceof Error ? error : new Error('passkey'))
      }, passkeyErrorMessage)
    },
  }
}

export type SignIn = ReturnType<typeof useSignIn>
