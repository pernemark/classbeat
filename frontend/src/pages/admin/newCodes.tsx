import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { useRouter } from '../../router/Router'
import { OneTimeCode } from './OneTimeCode'

/** A new code, and what the admin reads above it. */
export interface NewCode {
  what: 'invite' | 'redeem code'
  code: string
  note?: string
}

/**
 * The new codes of the page that is open, until each is closed. `AdminLayout` holds them, not the page: the
 * page goes away while the two-factor check is shown, and a code exists only in the answer that made it (#1710).
 * In memory only, never in storage, an address or a log. They end when the page is left, and with the layout,
 * which is one admin's; it calls `drop` when the server names somebody else or nobody.
 */
export function useNewCodes() {
  const { path } = useRouter()
  const [held, setHeld] = useState<{ path: string; codes: NewCode[]; dropped?: boolean }>({ path, codes: [] })
  if (held.path !== path) setHeld({ path, codes: [] })

  // Each one until it is closed: an answer that comes late must not take another code off the screen.
  const add = useCallback((made: NewCode) => {
    setHeld((now) => ({ ...now, codes: [made, ...now.codes] }))
  }, [])
  const close = useCallback((code: string) => {
    setHeld((now) => ({ ...now, codes: now.codes.filter((other) => other.code !== code) }))
  }, [])
  const drop = useCallback(() => {
    setHeld((now) => ({ ...now, codes: [], dropped: now.dropped || now.codes.length > 0 }))
  }, [])
  const { codes, dropped = false } = held
  return useMemo(() => ({ codes, dropped, add, close, drop }), [codes, dropped, add, close, drop])
}

const NewCodesContext = createContext<Omit<ReturnType<typeof useNewCodes>, 'drop'> | null>(null)
export const NewCodesProvider = NewCodesContext.Provider

function usePageCodes() {
  const codes = useContext(NewCodesContext)
  if (codes === null) throw new Error('new codes need an AdminLayout')
  return codes
}

/** Shows a new code on this page, above the ones already there. */
export const useAddCode = () => usePageCodes().add

/** Said wherever the layout shows something else than the page while it holds codes. */
export function KeptCodes() {
  return <p>Your new codes are kept, and shown again when the admin area opens. Reloading or leaving this page loses them.</p>
}

export function NewCodes() {
  const { codes, close } = usePageCodes()
  // There as soon as the page is: they come back after the layout's check. The first one takes the focus.
  const [back] = useState(codes[0]?.code)
  return codes.map(({ what, code, note }) => (
    <OneTimeCode
      key={code}
      shown={{ what, code }}
      back={code === back}
      onDone={() => {
        close(code)
      }}
    >
      {note !== undefined ? <p className="m-0 mb-3">{note}</p> : null}
    </OneTimeCode>
  ))
}
