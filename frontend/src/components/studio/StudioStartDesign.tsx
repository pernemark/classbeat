import { useEffect, useState } from 'react'
import type { ClassSummary } from '../../api/classes'
import { getJob } from '../../api/jobs'
import { useT } from '../../i18n/I18n'
import { StartNotice } from '../StartNotice'
import { Button } from '../ui/button'
import { Card, CardTitle } from '../ui/card'
import { recallStudioDesign } from './studioAction'
import { useStudioDesign } from './useStudioDesign'

/**
 * A studio class whose song list is approved but has no draft: the design never started (its
 * start failed, or the page was closed in between). The page has already read the list's job and
 * mounts this only for a `studio_songs` list. The same per-version key as the approval
 * page is used, so a start that did go through is returned, not made twice.
 */
export function StudioStartDesign({ summary }: { summary: ClassSummary }) {
  const t = useT()
  const { jobId, revisionId, state } = summary.songs
  const [ranFailed, setRanFailed] = useState<{ jobId: string; ranAndFailed: boolean } | null>(null)
  const { start, action } = useStudioDesign(summary.id)
  const approved = state === 'approved' && jobId !== null && revisionId !== null

  useEffect(() => {
    if (!approved) return
    const abort = new AbortController()
    const ran = recallStudioDesign(summary.id)
    const failed =
      ran === null
        ? Promise.resolve(false)
        : getJob(ran, abort.signal).then(
            (design) => design.kind === 'studio_design' && design.state === 'failed',
            () => false,
          )
    failed.then(
      (ranAndFailed) => {
        if (!abort.signal.aborted) setRanFailed({ jobId, ranAndFailed })
      },
      () => undefined,
    )
    return () => {
      abort.abort()
    }
  }, [approved, jobId, summary.id])

  if (!approved || ranFailed?.jobId !== jobId) return null
  return (
    <Card className="flex flex-col gap-3" data-testid="studio-start-design">
      <CardTitle>{ranFailed.ranAndFailed ? t('studio.designRunFailed') : t('studio.designFailed')}</CardTitle>
      <StartNotice start={action} classId={summary.id} />
      <div>
        <Button disabled={summary.openJob !== null || action.busy} onClick={() => { start(revisionId) }}>
          {t('studio.designRetry')}
        </Button>
      </div>
    </Card>
  )
}
