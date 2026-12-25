// Pure: which entitlement like the one asked for has appeared (#1650).
import type { Entitlement } from '../../api/admin'
import type { GrantInput } from '../../api/adminUserWrites'

const instant = (value: string | null) => (value === null ? null : Date.parse(value))

export function findGrant(
  entitlements: readonly Entitlement[],
  asked: GrantInput,
  before: ReadonlySet<string>,
): Entitlement | undefined {
  const features = [...asked.features].sort().join()
  return entitlements.find(
    (item) =>
      !before.has(item.id) &&
      item.source === 'grant' &&
      item.planId === asked.planId &&
      [...item.features].sort().join() === features &&
      instant(item.endsAt) === instant(asked.endsAt) &&
      item.note === asked.note,
  )
}
