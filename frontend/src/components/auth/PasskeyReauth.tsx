import type { ReactNode } from 'react'
import { listPasskeys, reauthFinish } from '../../api/passkeys'
import { passkeyErrorMessage, passkeyForReauth } from '../../auth/passkeyCeremony'
import { useSession } from '../../auth/SessionContext'
import { passkeysSupported } from '../../auth/webauthn'
import { useRead } from '../../hooks/useRead'
import { useT } from '../../i18n/I18n'
import { Button } from '../ui/button'
import type { useAccountChange } from '../account/useAccountChange'

interface Props {
  action: ReturnType<typeof useAccountChange>
  onDone: (success: boolean) => void
  /** The user has a passkey to use (`usePasskeyWay`). */
  has: boolean
  /** The action that goes on with it, in words. */
  wanted: string
  /** `Asked.destructive`. */
  destructive: boolean
}

/**
 * Whether there is a passkey to confirm with: read only where the flag is on and the browser has
 * WebAuthn. The prompt owns the read, so it can say that a way in could not be listed.
 */
export function usePasskeyWay() {
  const { session } = useSession()
  const offered = session?.passkeys === true && passkeysSupported()
  const read = useRead(listPasskeys, '', offered)
  return {
    ...read,
    has: offered && (read.data?.passkeys.length ?? 0) > 0,
    failure: offered ? read.failure : null,
  }
}

/**
 * "... with your passkey" in the re-authentication prompt (ADR 0019 section 8). Offered only
 * where the flag is on, the browser has WebAuthn and the user has a passkey to use: a passkey
 * confirms identity but is never a step-up, so the step-up prompt has no such button.
 */
export function PasskeyReauth({ action, onDone, has, wanted, destructive }: Props): ReactNode {
  const t = useT()
  if (!has) return null
  return (
    <Button
      variant={destructive ? 'danger' : 'secondary'}
      className="wrap-anywhere"
      disabled={action.busy}
      onClick={() => {
        void action.run(async () => {
          const credential = await passkeyForReauth() // the browser's dialog: Cancel works meanwhile, and then nothing is sent
          await action.send(async (listener) => {
            await reauthFinish(credential, listener)
            onDone(true)
          })
        }, passkeyErrorMessage)
      }}
    >
      {t('guard.confirmPasskey', { action: wanted })}
    </Button>
  )
}
