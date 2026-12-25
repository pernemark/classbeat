import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { logout, logoutAll } from '../api/auth'
import { sessionMark } from '../api/sessionWrites'
import { useWrite } from '../hooks/useWrite'
import { forgetExample } from '../lib/exampleHandoff'
import { forgetWords } from '../lib/waitingWords'
import { useRouter } from '../router/Router'
import { useSession } from './SessionContext'
import { useSessionLook, type Look } from './useSessionLook'
import { useSessionLost } from './useSessionLost'

/**
 * `in`: still signed in here. `again`: signed out, but a dropped sign-in went through after all.
 * `elsewhere`: signed out here, but the other devices are not known.
 */
export type SignOutVerdict = Look<'in' | 'again' | 'elsewhere'>

/**
 * Sign out and sign out everywhere, one at a time for the whole app: the page frame keeps it, so its
 * message outlives the page that asked. With no answer nothing is dropped and nothing says "signed
 * out" until the session itself says so, or an answer of this or an earlier sign-out does. Both may be
 * sent again: a sign-out of a session that is gone changes nothing (`auth/routes.py`).
 */
export function useSignOutFlow() {
  const { session, refresh, ended } = useSession()
  const { navigate } = useRouter()
  const write = useWrite({ repeat: true })
  const lost = useSessionLost()
  const { verdict, look, forget, say } = useSessionLook<'in' | 'again' | 'elsewhere'>()
  const [everywhere, setEverywhere] = useState(false)
  const find = useRef<() => void>(() => undefined)
  /** The newest sign-out: what it asked, whether it is without an answer, and how far one of them got. */
  const newest = useRef({ all: false, unanswered: false, gone: 'no' })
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
      const mine = { all, unanswered: false, gone: 'no' as 'no' | 'here' | 'everywhere' }
      const mark = sessionMark()
      /** Someone has signed in on this page since: nothing here is about that session. */
      const overtaken = () => sessionMark().signIns !== mark.signIns
      const droppedOne = () => sessionMark().drops !== mark.drops
      const leave = (how: 'here' | 'everywhere') => {
        const now = newest.current
        const first = now.gone === 'no'
        if (now.gone !== 'everywhere') now.gone = how
        if (!first) return
        // What was kept for the start page belongs to the browser, not the account: the next person must not inherit it.
        forgetExample()
        forgetWords()
        ended()
        navigate('/signin')
      }
      /** Signed out here, by whichever sign-out: says what is still open about the newest one. */
      const sayRest = () => {
        const now = newest.current
        if (now.all && now.unanswered && now.gone === 'here') say('elsewhere')
        else forget()
      }
      const search = () => {
        void look((seen) => {
          if (overtaken()) return null
          if (seen.session !== null) {
            setAbout(seen.session.id)
            return 'in'
          }
          leave('here')
          return all ? 'elsewhere' : null
        })
      }
      newest.current = mine
      setEverywhere(all)
      setAbout(sessionId)
      forget()
      void send((listener) => (all ? logoutAll(listener) : logout(listener)).catch(lost), {
        done: () => {
          leave(all ? 'everywhere' : 'here')
          mine.unanswered = false
          forget()
          void refresh().then((seen) => {
            // The cookie of a sign-in that this one dropped can have arrived first (`sessionWrites.ts`).
            if (!seen?.session || !droppedOne() || overtaken() || newest.current !== mine) return
            setAbout(seen.session.id)
            say('again')
          })
        },
        stale: (settled) => {
          // A newer sign-out was sent, but this one ended the session and its answer cleared the cookie.
          // (A sign-in since would have dropped it, `sessionWrites.ts`, and it would not come here.)
          if (settled === null) return
          leave(all ? 'everywhere' : 'here')
          sayRest()
          void refresh()
        },
        unknown: () => {
          mine.unanswered = true
          if (mine.gone !== 'no') {
            sayRest()
            return
          }
          find.current = search
          search()
        },
      }).then((sent) => {
        if (newest.current !== mine || (sent !== 'refused' && sent !== 'stale')) return
        mine.unanswered = sent === 'refused' // a refusal after an earlier one worked: the rest was not done
        if (mine.gone !== 'no') sayRest()
        else forget()
        if (sent === 'refused' && droppedOne()) {
          void refresh().then((seen) => {
            if (seen?.session && !overtaken()) setAbout(seen.session.id) // so its message shows
          })
        }
      })
    },
    [busy, ended, forget, look, lost, navigate, refresh, say, send, sessionId, verdict],
  )

  const fits = verdict === 'elsewhere' ? sessionId === null : sessionId === about
  return {
    busy: busy || verdict === 'checking',
    error: sessionId === about ? write.error : null,
    verdict: fits ? verdict : null,
    /** With `again`: who this browser is signed in as. */
    email: session?.user?.email ?? '',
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
