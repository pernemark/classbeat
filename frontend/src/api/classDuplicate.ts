import { ApiError } from './client'
import type { Listener } from './deadline'
import { object, text } from './decode'
import { EndedStartError, keyedStart } from './keyedStart'
import { errorMessage } from './messages'
import { planRefusalText } from './planMessages'
import type { CatalogueKey } from '../i18n/en'
import { t } from '../i18n/t'

// Duplicate a class (ADR 0007 amendment of 2026-11-03, part D; backend classbeat/classes/duplicate.py).
// The browser names a version by id and the hash of its content; the server copies it.

export const TITLE_MAX = 100

export interface Duplicated {
  classId: string
  revisionId: string
}

export async function duplicateClass(
  classId: string,
  revisionId: string,
  contentHash: string,
  title: string,
  /** Kept until a copy is known to be made: a retried request makes no second class and takes no second credit. */
  idempotencyKey: string,
  listener: Listener,
): Promise<Duplicated> {
  const sent = {
    body: { revision_id: revisionId, content_hash: contentHash, title },
    key: idempotencyKey,
    // A 500 the route gives by name: the stored version cannot be read, and nothing was made.
    refusals: ['internal'],
  }
  const decode = (value: unknown): Duplicated => {
    const body = object(value, 'duplicated')
    return { classId: text(body, 'class_id'), revisionId: text(body, 'revision_id') }
  }
  return keyedStart(`/api/classes/${encodeURIComponent(classId)}/duplicate`, sent, listener, decode, (made, repeated) => {
    // A copy is made at once, so one the server had already is an earlier press's.
    if (repeated) throw new EndedStartError(made.classId, true)
  })
}

/** The name the dialog proposes: the title with " (copy)" (in the active language), cut to the server's limit. */
export function copyTitle(title: string): string {
  const key = 'class.duplicate.copyOf'
  // The room the wording takes, so the title is cut to what is left whatever the language says.
  const room = TITLE_MAX - t(key, { title: '' }).length
  return t(key, { title: title.slice(0, room).trimEnd() })
}

const REASONS: Record<string, CatalogueKey> = {
  not_ready: 'class.duplicate.reason.not_ready',
  studio_not_duplicable: 'class.duplicate.reason.studio_not_duplicable',
  feature_off: 'class.duplicate.reason.feature_off',
  not_changeable: 'class.duplicate.reason.not_changeable',
  hash_mismatch: 'class.duplicate.reason.hash_mismatch',
  game_retired: 'class.reason.game_retired',
  not_found: 'class.duplicate.reason.not_found',
  invalid_input: 'class.duplicate.reason.invalid_input',
  idempotency_mismatch: 'class.duplicate.reason.idempotency_mismatch',
  internal: 'class.duplicate.reason.internal',
}

/** The refusals of a duplicate in plain sentences; the plan's (`quota`) as everywhere else. */
export function duplicateReasonText(error: unknown): string {
  const plan = planRefusalText(error)
  if (plan !== null) return plan
  if (error instanceof ApiError && error.reason !== null && Object.hasOwn(REASONS, error.reason)) {
    return t(REASONS[error.reason]!)
  }
  return errorMessage(error)
}
