import type { ReactNode } from 'react'
import type { StopJob } from '../../hooks/useStopJob'
import { Notice } from '../forms'
import { Button } from '../ui/button'
import { WriteUnknown } from '../WriteUnknown'

/** The Stop button of a running job, and over it what is known when a press was refused or got no answer. */
export function StopButton({ stop, children }: { stop: StopJob; children: ReactNode }) {
  return (
    <div data-screen-only="" className="flex flex-col items-start gap-3">
      <WriteUnknown write={stop.write} texts={{ late: 'job.stop.late', lost: 'job.stop.notTaken', unread: 'job.stop.unsure' }} />
      {stop.error !== null ? <Notice kind="error">{stop.error}</Notice> : null}
      <Button variant="secondary" disabled={stop.off} onClick={stop.press}>
        {children}
      </Button>
    </div>
  )
}
