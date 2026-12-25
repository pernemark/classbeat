import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { logout, logoutAll } from '../api/auth'
import { useWrite } from '../hooks/useWrite'
import { forgetExample } from '../lib/exampleHandoff'
import { useRouter } from '../router/Router'
import { useSession } from './SessionContext'
import { useSessionLook, type Look } from './useSessionLook'
import { useSessionLost } from './useSessionLost'

/** `in`: still signed in here. `elsewhere`: signed out here, but the other devices are not known. */
export type SignOutVerdict = Look<'in' | 'elsewhere'>

/**
 * Sign out and sign out everywhere, one at a time for the whole app: the page frame keeps it, so its
 * message outlives the page that asked. With no answer nothing is dropped and nothing says "signed
 * out" until the session itself says so. Both may be sent again: a sign-out of a session that is
 * gone changes nothing (`auth/routes.py`).
 */
export function useSignOutFlow() {
  const { session, refresh, ended } = useSession()
  const { navigate } = useRouter()
  const write = useWrite({ repeat: true })
  const lost = useSessionLost()
  const { verdict, look, forget } = useSessionLook<'in' | 'elsewhere'>()
  const [everywhere, setEverywhere] = useState(false)
  const find = useRef<() => void>(() => undefined)
  const sessionId = session?.session?.id ?? null
  /** The session it is about: what is said about its sign-out means nothing to the next one. */
  const [about, setAbout] = useState<string | null>(null)
  const { send, busy } = write

  useEffect(() => {
    if (verdict === 'elsewhere' && sessionId !== null) forget()
  }, [verdict, sessionId, forget])

  const signOut = useCallback(
    (all: boolean) => {
      if (busy || verdict === 'checking') return
      let left = false
      const leave = () => {
        if (left) return
        left = true
        // A kept example slug belongs to the browser, not the account: the next person must not inherit it.
        forgetExample()
        ended()
        navigate('/signin')
      }
      const search = () => {
        void look((seen) => {
          if (seen.session !== null) {
            setAbout(seen.session.id)
            return 'in'
          }
          leave()
          return all ? 'elsewhere' : null
        })
      }
      setEverywhere(all)
      setAbout(sessionId)
      forget()
      void send((listener) => (all ? logoutAll(listener) : logout(listener)).catch(lost), {
        done: () => {
          forget()
          leave()
          void refresh()
        },
        stale: () => {
          void refresh() // a newer sign-out has taken over, and this answer may have ended the session
        },
        unknown: () => {
          if (left) return
          find.current = search
          search()
        },
      }).then((sent) => {
        if (sent === 'refused') forget()
      })
    },
    [busy, ended, forget, look, lost, navigate, refresh, send, sessionId, verdict],
  )

  const fits = verdict === 'elsewhere' ? sessionId === null : sessionId === about
  return {
    busy: busy || verdict === 'checking',
    error: sessionId === about ? write.error : null,
    verdict: write.unknown && fits ? verdict : null,
    everywhere,
    signOut,
    lookAgain: () => {
      find.current()
    },
  }
}

export type SignOut = ReturnType<typeof useSignOutFlow>

export const SignOutContext = createContext<SignOut | null>(null)

/** The app's one sign-out, given by the page frame (`AppShell`). */
export function useSignOut(): SignOut {
  const value = useContext(SignOutContext)
  if (value === null) throw new Error('useSignOut needs the page frame')
  return value
}
