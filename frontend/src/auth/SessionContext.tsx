import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { getSession, type SessionState } from '../api/auth'
import { isPageTaken, pageBelongsTo } from '../api/pageOwner'
import { frontBoxWords } from '../lib/frontBox'
import { failureOf, type ReadFailure } from '../lib/readState'
import { clearSubmittedInputs } from '../lib/submittedInput'
import { keepForSignedIn } from '../lib/waitingWords'
import { setPhoneSignIn } from './phoneSignIn'

type Status = 'loading' | 'ready' | 'error'

interface SessionValue {
  status: Status
  session: SessionState | null
  /** Why the newest read brought nothing, while `status` is `error`: nothing is known about a sign-in. */
  failure?: ReadFailure | null
  /**
   * Fetches the session again (after sign-in, re-authentication, MFA ...). With no answer the page
   * keeps the session it knows; `null` says nothing was learnt. `newSession` is for a sign-in: the
   * known session no longer holds, so the page says it could not be read.
   */
  refresh: (options?: { newSession?: boolean }) => Promise<SessionState | null>
  /** The server has ended this session (sign-out, delete ...): drop it at once, whatever comes next. */
  ended: () => void
  /** Goes up with every `ended()`: what a form says about an earlier session no longer holds. */
  ends?: number
}

function signedOut(): void {
  clearSubmittedInputs()
  setPhoneSignIn(false)
}

/** Before the page changes over: the front page gives way to Home, and what was written in its box waits (#1663). */
function arrived(session: SessionState): void {
  if (session.authenticated) keepForSignedIn(frontBoxWords())
  else signedOut()
}

const SessionContext = createContext<SessionValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading')
  const [session, setSession] = useState<SessionState | null>(null)
  const [failure, setFailure] = useState<ReadFailure | null>(null)
  const [ends, setEnds] = useState(0)

  // Reads can overlap (the first read on mount, one after sign-in, one after sign-out) and answer out of
  // order. Only the read that started last may set the state: an older answer that arrives late would
  // bring a signed-out browser back to a signed-in view (the account menu staying after Sign out).
  const started = useRef(0)

  const show = useCallback((next: SessionState) => {
    arrived(next)
    pageBelongsTo(next.user?.id ?? null)
    setSession(next)
    setStatus('ready')
  }, [])

  const ended = useCallback(() => {
    if (isPageTaken()) return // it is being loaded again, and this session is not the one that ended
    pageBelongsTo(null)
    started.current += 1 // an open read was asked before the session ended
    signedOut()
    setEnds((n) => n + 1)
    setSession((was) =>
      was === null ? null : { ...was, authenticated: false, user: null, session: null },
    )
  }, [])

  const refresh = useCallback(async (options?: { newSession?: boolean }) => {
    const mine = ++started.current
    if (options?.newSession === true) pageBelongsTo(null) // whoever it names signed in here
    try {
      const next = await getSession()
      if (mine === started.current) show(next)
      return next
    } catch (error) {
      if (mine === started.current) {
        setFailure(failureOf(error))
        // Only a page that knows nothing yet, or whose answer no longer holds, is taken away.
        setStatus((was) => (was === 'ready' && options?.newSession !== true ? was : 'error'))
      }
      return null
    }
  }, [show])

  useEffect(() => {
    let current = true
    const mine = ++started.current
    getSession().then(
      (next) => {
        if (current && mine === started.current) show(next)
      },
      (error: unknown) => {
        if (current && mine === started.current) {
          setFailure(failureOf(error))
          setStatus('error')
        }
      },
    )
    return () => {
      current = false
    }
  }, [show])

  const value = useMemo(
    () => ({ status, session, failure, refresh, ended, ends }),
    [status, session, failure, refresh, ended, ends],
  )
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

/** Whether a signed-in session is known. Never throws: the router asks, and tests mount it alone. */
export function useIsAuthenticated(): boolean {
  return useContext(SessionContext)?.session?.authenticated === true
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (value === null) throw new Error('useSession needs a SessionProvider')
  return value
}
