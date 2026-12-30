import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import type { Listener } from '../api/deadline'
import { errorMessage } from '../api/messages'
import { useWrite } from '../hooks/useWrite'
import { forgetWords } from '../lib/waitingWords'
import { useRouter } from '../router/Router'
import { useSession } from './SessionContext'
import { useSessionLook, type Look } from './useSessionLook'
import { useSessionLost } from './useSessionLost'

/**
 * `here`: the account is still there. `gone`: signed out, which is what a deletion does, and other things
 * too. `done`: the answer came after that, and the account is deleted.
 */
export type DeletionVerdict = Look<'here' | 'gone' | 'done'>

/**
 * Deleting the account, kept by the page frame like the sign-out: when it goes through without an answer
 * the user is signed out and the account page is gone, and what was found is still said. It never says
 * "deleted" without the answer. It may be asked for again only when no answer can come any more: the
 * second one then finds the account still there, or nobody signed in (`account/routes.py`).
 */
export function useDeletionFlow() {
  const { session, refresh, ended } = useSession()
  const { navigate } = useRouter()
  const write = useWrite({ repeat: 'lost' })
  const lost = useSessionLost()
  const { verdict, look, forget, say } = useSessionLook<'here' | 'gone' | 'done'>()
  const find = useRef<() => void>(() => undefined)
  /** The user it is about: nothing here means anything to another one. */
  const [about, setAbout] = useState<string | null>(null)
  /** The last one was late or lost, so what it says belongs where that was said. */
  const [waited, setWaited] = useState(false)
  const user = session?.user?.id ?? null
  const current = useRef(user)
  useEffect(() => {
    current.current = user
  })
  const { send } = write
  const over = verdict === 'gone' || verdict === 'done'

  useEffect(() => {
    if (over && user !== null) forget() // signed in since
  }, [over, user, forget])

  // In doubt, and signed out as found by any other read: the account may be gone, so its browser's words go too.
  useEffect(() => {
    if (waited && user === null) forgetWords()
  }, [waited, user])

  const remove = useCallback(
    (task: (listener: Listener) => Promise<void>) => {
      const mine = current.current
      let doubt = false
      let left = false
      const gone = () => {
        left = true
        forgetWords()
        say('gone')
      }
      find.current = () => {
        if (left) return
        void look((seen) => {
          if (seen.user === null) {
            left = true
            forgetWords()
            return 'gone'
          }
          return seen.user.id === mine ? 'here' : null
        })
      }
      void send((listener) => task(listener).catch(lost), {
        done: () => {
          forgetWords() // the front page's words belong to the browser: gone with the account (#1663)
          if (current.current === null) {
            say('done')
            return
          }
          forget()
          ended()
          navigate('/')
          void refresh()
        },
        unknown: () => {
          doubt = true
          setWaited(true)
          find.current()
        },
        // The session is gone: by an earlier try, for all the page knows.
        describe: (error, before) => {
          if (!(before || doubt) || !(error instanceof ApiError) || error.status !== 401) return errorMessage(error)
          gone()
          return null
        },
      }).then((sent) => {
        if (sent === 'refused' && !left) forget()
      })
    },
    [ended, forget, look, lost, navigate, refresh, say, send],
  )

  const fits = over ? user === null : user === null || user === about
  return {
    busy: write.busy || verdict === 'checking',
    /** No answer can come any more. */
    lost: write.lost,
    error: user === about ? write.error : null,
    waited,
    verdict: fits ? verdict : null,
    remove: (task: (listener: Listener) => Promise<void>) => {
      setAbout(user)
      setWaited(false)
      forget()
      remove(task)
    },
    lookAgain: () => {
      find.current()
    },
  }
}

export type Deletion = ReturnType<typeof useDeletionFlow>

export const DeletionContext = createContext<Deletion | null>(null)

/** The app's one account deletion, given by the page frame (`AppShell`). */
export function useDeletion(): Deletion {
  const value = useContext(DeletionContext)
  if (value === null) throw new Error('useDeletion needs the page frame')
  return value
}
