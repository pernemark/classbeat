import { ApiError } from '../api/client'
import { OutcomeUnknownError } from '../api/deadline'
import { errorMessage } from '../api/messages'
import type { TFunction } from '../i18n/t'
import { REFUSALS } from './handoffRefusal'

/**
 * What the confirm screen says when the re-read was refused (#1538). The refusals the hand-off
 * has (`feature_off`, `class_busy`, `not_ready` ...) keep their words; what a
 * re-read adds has their own; anything else is the generic answer text.
 */
export function rereadErrorText(t: TFunction, error: unknown): string {
  if (error instanceof OutcomeUnknownError) return t('interp.confirm.unanswered', { button: t('interp.confirm.update') })
  if (error instanceof ApiError && error.reason !== null) {
    // The playlists the answer names are read with Spotify, so either connection can be the one that is missing.
    if (error.reason === 'not_connected') return t('interp.confirm.error.connection')
    if (error.reason === 'chat_full') return t('interp.confirm.error.full')
    if (error.reason === 'invalid_answer' || error.reason === 'invalid_input') return t('interp.confirm.error.answer')
    const known = REFUSALS[error.reason]
    if (known !== undefined) return t(known.text)
  }
  return errorMessage(error)
}
