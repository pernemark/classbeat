import { adminWrite, decodeEntitlement, userPath, type Entitlement } from './admin'
import { readAnswer, type Listener } from './deadline'
import type { JsonObject } from './decode'

// The writes of the admin area's Users (backend/src/classbeat/admin/users.py) and the credit refund
// (usage.py). All are heard out: the server may have acted although the answer is late or lost.

export interface GrantInput {
  planId: string | null
  features: string[]
  /** An instant with its time zone (ISO 8601), or null for no end. */
  endsAt: string | null
  note: string | null
}

export async function grantEntitlement(id: string, input: GrantInput, listener: Listener): Promise<Entitlement> {
  const body: JsonObject = { features: input.features }
  if (input.planId !== null) body.plan_id = input.planId
  if (input.endsAt !== null) body.ends_at = input.endsAt
  if (input.note !== null) body.note = input.note
  return readAnswer(await adminWrite('POST', `${userPath(id)}/entitlements`, listener, body), decodeEntitlement)
}

export async function revokeEntitlement(id: string, entitlementId: string, listener: Listener): Promise<void> {
  await adminWrite('POST', `${userPath(id)}/entitlements/${encodeURIComponent(entitlementId)}/revoke`, listener)
}

export async function disableUser(id: string, listener: Listener): Promise<void> {
  await adminWrite('POST', `${userPath(id)}/disable`, listener)
}

export async function enableUser(id: string, listener: Listener): Promise<void> {
  await adminWrite('POST', `${userPath(id)}/enable`, listener)
}

/** Deletes the account. The typed email goes in the request body only. */
export async function deleteUser(id: string, typedEmail: string, listener: Listener): Promise<void> {
  await adminWrite('DELETE', userPath(id), listener, { email: typedEmail })
}

/** Refunds a used (committed) credit: the user gets the class back this month. */
export async function refundCredit(id: string, ledgerId: string, listener: Listener): Promise<void> {
  await adminWrite('POST', `${userPath(id)}/credits/${encodeURIComponent(ledgerId)}/refund`, listener)
}
