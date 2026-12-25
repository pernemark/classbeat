import type { SignIn } from '../../auth/useSignIn'
import { useT } from '../../i18n/I18n'
import { usePasskeyAutofill } from './usePasskeyAutofill'
import { Button } from '../ui/button'

/**
 * "Use a passkey" (ADR 0019 section 5) and the autofill that shares its ceremony. The
 * caller renders it only where the flag is on and the browser supports WebAuthn.
 */
export function PasskeySignIn({ signIn }: { signIn: SignIn }) {
  const t = useT()
  usePasskeyAutofill({ paused: signIn.autofillPaused, onPicked: signIn.autofill, onError: signIn.fail })
  return (
    <Button variant="secondary" className="w-full"
      type="button"
      disabled={signIn.busy}
      onClick={() => {
        void signIn.passkey()
      }}
    >
      {t('passkey.signIn')}
    </Button>
  )
}
