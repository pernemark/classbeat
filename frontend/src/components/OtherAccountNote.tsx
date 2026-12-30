import { useEffect } from 'react'
import { takeArrival } from '../api/pageOwner'
import { useSession } from '../auth/SessionContext'
import { useT } from '../i18n/I18n'
import { toast } from './ui/toast'

const ID = 'other-account'

/** Says why the page changed, once it shows the account that was found (`pageOwner.ts`). Mount once near the root. */
export function OtherAccountNote() {
  const text = useT()('error.reason.other_account')
  const { status, session } = useSession()
  useEffect(() => {
    if (status !== 'ready' || !takeArrival()) return
    if (session?.authenticated === true) toast(text, { id: ID })
  }, [status, session, text])
  useEffect(() => {
    toast.reword(ID, text) // the page's language can arrive after its session
  }, [text])
  return null
}
