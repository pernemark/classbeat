import type { ReactNode } from 'react'
import type { StopJob } from '../../hooks/useStopJob'
import { useT } from '../../i18n/I18n'
import { Notice } from '../forms'
import { Button } from '../ui/button'

/** The Stop button of a running job, and under what it says when a press stopped nothing or got no answer. */
export function StopButton({ stop, children }: { stop: StopJob; children: ReactNode }) {
  const t = useT()
  return (
    <>
      {stop.error !== null ? <Notice kind="error">{stop.error}</Notice> : null}
      {stop.unsure ? <Notice kind="error">{t('job.stop.unsure')}</Notice> : null}
      <p className="m-0 flex flex-wrap gap-3">
        {stop.unsure ? (
          <Button variant="secondary" onClick={stop.check}>
            {t('unknown.check')}
          </Button>
        ) : (
          <Button variant="secondary" disabled={stop.off} onClick={stop.press}>
            {children}
          </Button>
        )}
      </p>
    </>
  )
}
