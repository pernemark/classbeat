import { CircleAlert } from 'lucide-react'
import { useSignOut } from '../../auth/useSignOut'
import { useT } from '../../i18n/I18n'
import { Button } from '../ui/button'
import { UnknownNotice } from '../UnknownNotice'

/**
 * A sign-out with no answer, or one that was refused. It says "signed out" only where the session said
 * so, and otherwise what to do before leaving a shared computer.
 */
export function SignOutNotice() {
  const t = useT()
  const { verdict, everywhere, email, error, busy, signOut, lookAgain } = useSignOut()
  const button = t(everywhere ? 'devices.signOutAll' : 'account.signOut')
  const check = t('unknown.check')

  if (error) {
    return (
      <p role="alert" className="m-0 mb-4 flex items-start gap-3 rounded-md border-[3px] border-solid border-text px-4 py-3 font-semibold">
        <CircleAlert aria-hidden="true" size={20} className="mt-0.5 shrink-0" />
        {error}
      </p>
    )
  }
  if (verdict === null) return null
  if (verdict === 'checking') return <UnknownNotice checking>{[t('unknown.signOut.checking')]}</UnknownNotice>
  if (verdict === 'elsewhere') return <UnknownNotice>{[t('unknown.signOut.elsewhere')]}</UnknownNotice>
  const again = (
    <Button
      variant="secondary"
      disabled={busy}
      onClick={() => {
        signOut(everywhere)
      }}
    >
      {button}
    </Button>
  )
  const still = verdict === 'in' ? t('unknown.signOut.in', { button }) : t('unknown.signOut.again', { email, button })
  return verdict !== 'unread' ? (
    <UnknownNotice actions={again}>{[still, t('unknown.signOut.shared')]}</UnknownNotice>
  ) : (
    <UnknownNotice
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={lookAgain}>
            {check}
          </Button>
          {again}
        </div>
      }
    >
      {[t('unknown.signOut.unread', { button, check }), t('unknown.signOut.shared')]}
    </UnknownNotice>
  )
}
