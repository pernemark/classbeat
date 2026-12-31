import { useComposerFlag } from '../../hooks/composer/useComposerFlag'
import { usePendingMessages } from '../../hooks/composer/usePendingMessages'
import { useT } from '../../i18n/I18n'
import { pendingOf } from '../../lib/composer/driver'
import { Notice } from '../forms'

/**
 * On the job page, beside the approval: a chat message of the class is stored and this list is without it
 * (ADR 0038, amendment of 2026-11-24, decision 3). Only while the plan does not cover the composer: then the
 * server lets the approval through, and the class page says the same. Otherwise it refuses `message_pending`.
 */
export function UnsentMessage({ classId }: { classId: string }) {
  const t = useT()
  const { flag } = useComposerFlag(true)
  const { messages } = usePendingMessages(classId, 0, flag === 'uncovered')
  if (flag !== 'uncovered' || messages === null || pendingOf(messages) === null) return null
  return <Notice kind="warning">{t('cw.chat.pendingHeld')}</Notice>
}
