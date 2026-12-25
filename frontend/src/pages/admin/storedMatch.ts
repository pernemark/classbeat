// Pure: whether what the server stores now is what was sent (#1650). A setting is stored as sent
// (`flags/core.py`, `flags/mail_settings.py`); only the switched-off mail kinds are put in order.
import type { Plan, PlanLimits } from '../../api/adminSettings'

/** `wanted` null: nothing stored. A trial or a banner is compared field by field. */
export function sameStored(stored: unknown, wanted: unknown): boolean {
  if (wanted === null) return stored === null
  if (typeof wanted !== 'object') return stored === wanted
  if (typeof stored !== 'object' || stored === null) return false
  const have = Object.entries(stored)
  const asked = wanted as Record<string, unknown>
  return have.length === Object.keys(asked).length && have.every(([key, value]) => asked[key] === value)
}

export function sameSet(one: readonly string[], other: readonly string[]): boolean {
  return [...one].sort().join() === [...other].sort().join()
}

export function hasLimits(plan: Plan | undefined, changed: PlanLimits): boolean {
  return plan !== undefined && (Object.keys(changed) as (keyof PlanLimits)[]).every((key) => plan[key] === changed[key])
}
