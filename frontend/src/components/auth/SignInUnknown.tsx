import type { SignIn } from '../../auth/useSignIn'
import { useT } from '../../i18n/I18n'
import { Button } from '../ui/button'
import { UnknownNotice } from '../UnknownNotice'

/** A sign-in with no answer: the same words whatever was typed, from what the session says. */
export function SignInUnknown({ signIn }: { signIn: SignIn }) {
  const t = useT()
  const { verdict } = signIn
  if (verdict === null) return null
  const check = t('unknown.check')
  if (verdict === 'unread') {
    return (
      <UnknownNotice actions={<Button variant="secondary" onClick={signIn.lookAgain}>{check}</Button>}>
        {[t(signIn.error ? 'unknown.signIn.unreadRefused' : 'unknown.signIn.unread', { check })]}
      </UnknownNotice>
    )
  }
  if (verdict === 'other') {
    return (
      <UnknownNotice actions={<Button variant="secondary" onClick={signIn.goOn}>{t('common.continue')}</Button>}>
        {[t('unknown.signIn.other', { email: signIn.other })]}
      </UnknownNotice>
    )
  }
  return (
    <UnknownNotice checking={verdict === 'checking'}>
      {[t(verdict === 'checking' ? 'unknown.signIn.checking' : 'unknown.signIn.not')]}
    </UnknownNotice>
  )
}
