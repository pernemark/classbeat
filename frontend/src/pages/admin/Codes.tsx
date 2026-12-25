import { useState } from 'react'
import { InviteCodes } from './InviteCodes'
import { OneTimeCode, type Shown } from './OneTimeCode'
import { RedeemCodes } from './RedeemCodes'

/**
 * Codes (ADR 0011 section 6): invites and redeem codes. A new code comes back once, in the create
 * response; it is shown here with a copy button until the admin closes it or leaves the page, and
 * is never kept anywhere else (no storage, no URL, not in the lists, which never carry it).
 */
export function Codes() {
  // Each one until it is closed: an answer that comes late must not take another code off the screen.
  const [shown, setShown] = useState<Shown[]>([])
  const add = (made: Shown) => {
    setShown((now) => [made, ...now])
  }
  return (
    <div className="flex flex-col gap-4">
      {shown.map((one) => (
        <OneTimeCode
          key={one.code}
          shown={one}
          onDone={() => {
            setShown((now) => now.filter((other) => other.code !== one.code))
          }}
        />
      ))}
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
