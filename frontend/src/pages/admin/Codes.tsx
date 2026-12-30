import { InviteCodes } from './InviteCodes'
import { NewCodes, useAddCode } from './newCodes'
import { RedeemCodes } from './RedeemCodes'

/**
 * Codes (ADR 0011 section 6): invites and redeem codes. A new code comes back once, in the create
 * response; it is shown here with a copy button until the admin closes it or leaves the page, and
 * is never kept anywhere else (no storage, no URL, not in the lists, which never carry it).
 */
export function Codes() {
  const add = useAddCode()
  return (
    <div className="flex flex-col gap-4">
      <NewCodes />
      <InviteCodes
        onCreated={(code) => {
          add({ what: 'invite', code })
        }}
      />
      <RedeemCodes
        onCreated={(code) => {
          add({ what: 'redeem code', code })
        }}
      />
    </div>
  )
}
