import { lazy, Suspense, useState } from 'react'
import type { Deleted } from '../api/classes'
import { ClassBody } from '../components/classes/ClassBody'
import { ClassUnavailable } from '../components/classes/ClassUnavailable'
import { ComposerWorkspace } from '../components/composer/ComposerWorkspace'
import { ReadFailed } from '../components/ReadFailed'
import { RequireAuth } from '../components/RequireAuth'
import { useComposerFlag } from '../hooks/composer/useComposerFlag'
import { useClassData } from '../hooks/useClassData'
import { useT } from '../i18n/I18n'
import { isComposerClass } from '../lib/composer/workspaceKind'
import { Loading } from '../components/Loading'

// The page after a deletion loads when a class is deleted.
const DeletedClass = lazy(() => import('../components/classes/DeletedClass'))

export function ClassPage({ classId }: { classId: string }) {
  return (
    <RequireAuth>
      <ClassView classId={classId} />
    </RequireAuth>
  )
}

/**
 * The class page. A class the server says is a composer class (ADR 0038
 * section 10.2) gets the workspace, with the flag on or off: it follows the class, not today's
 * flag. The flag is read only for a composer class (paused notice, pending messages); every other class
 * gets the page it had and never waits for it.
 */
function ClassView({ classId }: { classId: string }) {
  const t = useT()
  const { state, reload, changed, behind } = useClassData(classId)
  const summary = state.status === 'ready' ? state.data.summary : null
  const composer = summary !== null && summary.composer.composer && !summary.soundless
  const { flag, retry } = useComposerFlag(composer)
  const [deleted, setDeleted] = useState<Deleted | null>(null)
  if (deleted !== null) {
    return (
      <Suspense fallback={null}>
        <DeletedClass deleted={deleted} />
      </Suspense>
    )
  }
  if (state.status !== 'ready') return <ClassUnavailable classId={classId} state={state} onRetry={reload} />
  const isComposer = isComposerClass(state.data.summary)
  if (isComposer && flag === 'loading') return <Loading className="m-0" />
  return (
    <>
      {state.failure !== null && !isComposer ? (
        // What is shown under it is from before: a version may be ready that nothing else would bring in.
        <div className="mx-auto mb-5 w-full max-w-6xl">
          <ReadFailed failure={state.failure} reading={state.reading} onRetry={reload} message={t('class.page.newestFailed')} />
        </div>
      ) : null}
      {isComposer && flag !== 'loading' ? (
        <ComposerWorkspace classId={classId} data={state.data} reload={reload} onDeleted={setDeleted} read={{ failure: state.failure, reading: state.reading, behind, changed }} flag={flag} onRetryFlag={retry} />
      ) : (
        <ClassBody classId={classId} data={state.data} read={state} reload={reload} onDeleted={setDeleted} />
      )}
    </>
  )
}
