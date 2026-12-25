import { ApiError } from '../api/client'
import { currentReasonText, isStale } from '../api/classMessages'
import { getClass, getRevision, type RevisionSummary } from '../api/classes'
import { pickCurrent } from '../api/classWrites'
import { t } from '../i18n/t'
import { contentHash } from '../lib/canonical'
import { useLook } from './useLook'
import { useWrite } from './useWrite'

/** The refusal of a pick whose class has another current version than at the press. */
const isMoved = (error: unknown) => error instanceof ApiError && error.reason === 'stale_revision'

/**
 * "Use this version": makes a version of the class the current one (ADR 0007 section 2). The press names the
 * version that was current then, so one that arrives late never undoes a newer one, and the button works
 * again as soon as an answer is late. Without an answer the class is read: when it has the version, that is it.
 * `error` holds the text of an unknown outcome too, for the pages that show nothing else of this hook.
 */
export function useUseRevision(classId: string, reload: () => void, onDone: () => void) {
  const write = useWrite({ repeat: true, holdBack: 'left' })
  const { verdict, look, forget } = useLook<string | null, 'not'>(async () => (await getClass(classId)).currentRevisionId)
  const use = (revision: RevisionSummary) => {
    const picked = () => {
      forget()
      onDone()
      reload()
    }
    const isCurrent = async () => (await getClass(classId)).currentRevisionId === revision.id
    void write.send(
      async (listener, turn) => {
        forget()
        const current = (await getClass(classId)).currentRevisionId
        if (current === revision.id) return
        // The hash of the content the server holds for this version: it only goes through if
        // the revision is the one named.
        const hash = await contentHash((await getRevision(classId, revision.id)).raw)
        turn()
        try {
          await pickCurrent(classId, revision.id, hash, current, listener)
        } catch (error) {
          // An earlier press of the same went through in between.
          if (!isMoved(error) || !(await isCurrent())) throw error
        }
      },
      {
        done: picked,
        unknown: () => {
          void look((seen) => {
            if (seen !== revision.id) return 'not'
            write.settle()
            picked()
            return null
          })
        },
        describe: (error) => {
          if (isStale(error) || isMoved(error)) reload()
          return currentReasonText(error)
        },
      },
    )
  }
  const unknown = !write.unknown ? null : verdict === 'checking' ? t('unknown.write.checking') : t('class.use.unknown', { button: t('class.useThisVersion') })
  /** Set while `error` says that nothing is known, or not yet: a page can then show it as such (`UnknownNotice`). */
  const doubt = unknown === null || write.error !== null ? null : verdict === 'checking' ? ('checking' as const) : ('unknown' as const)
  return { use, error: write.error ?? unknown, doubt, upgrade: write.upgrade, busy: write.busy }
}
