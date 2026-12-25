import { useCallback, useEffect, useRef, useState } from 'react'
import type { SessionState } from '../api/auth'
import { OutcomeUnknownError, SupersededError, type Listener } from '../api/deadline'
import { sessionMark } from '../api/sessionWrites'
import type { SignedIn } from '../api/signedIn'
import { useWrite, type Sent } from '../hooks/useWrite'
import { finishPasskey, passkeyErrorMessage, pickPasskey, type PickedPasskey } from './passkeyCeremony'
import { setPhoneSignIn } from './phoneSignIn'
import { useSession } from './SessionContext'
import { useSessionLook } from './useSessionLook'

/** Goes on as signed in; `seen` is the new session, or null when it could not be read. */
type Arrive = (role: string, seen: SessionState | null) => void

interface Extra {
  crossPlatform?: boolean
  /** The address that was typed: the session of that account is what was asked for. */
  email?: string
  /** What the request carried is used up (a captcha token). */
  spent?: () => void
  describe?: (error: unknown) => string | null
}

const roleOf = ({ user, session }: SessionState) => (session?.adminPendingMfa ? 'admin' : (user?.role ?? 'user'))
const same = (a: string | undefined, b: string | undefined) =>
  a !== undefined && a.trim().toLowerCase() === b?.trim().toLowerCase()

/**
 * The one sign-in of the sign-in page: password, passkey button and passkey autofill share it, so two
 * are never open at once. When no answer comes, the session is read before anything is offered: a new
 * one means that it went through, none that another try is right (the server keeps at most a session
 * nobody holds, `api/sessionWrites.ts`), and one that cannot be read keeps the form shut.
 *
 * A try that dropped an earlier one may find the browser signed in by that one (`other`): its cookie can
 * have arrived first. So the session is read after a refusal too, and the user is told who is signed in.
 */
export function useSignIn(arrive: Arrive) {
  const { session, refresh, ends } = useSession()
  const write = useWrite({ repeat: true })
  const { verdict, look, forget, say } = useSessionLook<'not' | 'other'>()
  const [button, setButton] = useState<'idle' | 'prompt' | 'sent'>('idle')
  const find = useRef<() => void>(() => undefined)
  const turn = useRef(0)
  const before = session?.session?.id ?? null
  const looking = verdict === 'checking' || verdict === 'unread'
  const { send: sendWrite, run, clear } = write

  // What the form says is about the session it knew. A sign-out ends that; a newer read is worth a look.
  const known = useRef({ session, ends })
  useEffect(() => {
    const was = known.current
    known.current = { session, ends }
    if (was.ends !== ends) {
      forget()
      clear()
    } else if (was.session !== session && verdict === 'unread') find.current()
  }, [session, ends, verdict, forget, clear])

  const send = useCallback(
    async (
      task: (listener: Listener) => Promise<SignedIn>,
      { crossPlatform = false, email, spent, describe }: Extra = {},
    ): Promise<Sent> => {
      if (looking) return 'shut'
      const mine = ++turn.current
      const { drops } = sessionMark()
      const droppedOne = () => sessionMark().drops !== drops
      const isNew = (seen: SessionState) => seen.session !== null && seen.session.id !== before
      let refused = false
      const search = (judge: (seen: SessionState) => 'not' | 'other' | 'checking' | null) => {
        find.current = () => {
          void look(judge)
        }
        find.current()
      }
      forget()
      const sent = await sendWrite(
        async (listener) => {
          try {
            return await task(listener)
          } catch (error) {
            refused = !(error instanceof SupersededError || error instanceof OutcomeUnknownError)
            throw error
          }
        },
        {
          done: async ({ id, role }) => {
            forget()
            // Only the browser's exact "cross-platform" counts (ADR 0019, owner question 4).
            setPhoneSignIn(crossPlatform)
            const seen = await refresh({ newSession: true })
            if (seen?.user && seen.user.id !== id) {
              setPhoneSignIn(false)
              say('other')
            } else arrive(role, seen)
          },
          stale: (settled) => {
            // The page was left (a newer sign-in would have dropped this one): the browser may be signed in now.
            if (settled !== null) setPhoneSignIn(crossPlatform)
            void refresh({ newSession: settled !== null })
          },
          spent,
          unknown: () => {
            search((seen) => {
              if (!isNew(seen)) return 'not'
              if (droppedOne() && !same(email, seen.user?.email)) return 'other'
              setPhoneSignIn(crossPlatform)
              arrive(roleOf(seen), seen)
              return 'checking' // until the page has gone on
            })
          },
          describe,
        },
      )
      if (mine !== turn.current) return sent
      if (refused && droppedOne()) {
        if (sent === 'refused') search((seen) => (isNew(seen) ? 'other' : null))
        else if (sent === 'stale') void refresh() // the page was left, and the header must not be wrong
      } else if (sent === 'refused' || sent === 'stale') forget()
      return sent
    },
    [arrive, before, forget, look, looking, refresh, say, sendWrite],
  )

  const sendPasskey = (picked: PickedPasskey, describe: Extra['describe']) =>
    send((listener) => finishPasskey(picked, listener), { crossPlatform: picked.got.crossPlatform, describe })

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
  const other = session?.user?.email ?? null
  /** What is known about a sign-in with no answer; a refusal's own text comes before "checking". */
  const hidden = (verdict === 'checking' && write.error) || (verdict === 'other' && other === null)
  return {
    busy,
    error: write.error,
    clear: write.clear,
    verdict: hidden ? null : verdict,
    /** With `other`: who this browser is signed in as. */
    other: other ?? '',
    goOn: () => {
      if (session !== null) arrive(roleOf(session), session)
    },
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
