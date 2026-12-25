import { useState } from 'react'
import { ApiError } from '../../api/client'
import { getJob, stopJob, type Job } from '../../api/jobs'
import { approveSongs } from '../../api/songs'
import { approveRefusal } from '../../api/songMessages'
import { studioError } from '../../api/studioSongs'
import { useCheckedWrite } from '../../hooks/useCheckedWrite'
import { useStudioDesign } from './useStudioDesign'

/**
 * Approve and "Try again later" on a waiting studio list. The server makes nothing of a second approval or a
 * second stop, and the job says whether the first one counted (`jobs/approval.py`, `jobs/user.py cancel`).
 * The approval goes on to the design by itself; when only that did not start, the next press starts only that.
 */
export function useStudioDecisions(job: Job) {
  const [approved, setApproved] = useState(false)
  // Approved by an earlier press whose answer was lost: no "approved, but" lead-in.
  const [earlier, setEarlier] = useState(false)
  const [stopped, setStopped] = useState(false)
  const approval = useCheckedWrite<Job>({ read: () => getJob(job.id), holdBack: 'left' })
  // A stop is sent also for who left the page at once.
  const stop = useCheckedWrite<Job>({ read: () => getJob(job.id) })
  const design = useStudioDesign(job.classId)

  const approve = (revisionId: string, contentHash: string) => {
    if (approved) {
      design.start(revisionId)
      return
    }
    void approval.send((listener) => approveSongs(job.id, revisionId, contentHash, listener), {
      went: (seen) => seen.approvedAt !== null,
      // The list is approved already, so go on to the design (which asks the server for an approved list).
      already: (error) => error instanceof ApiError && error.reason === 'not_waiting',
      done: (answer) => {
        setApproved(true)
        setEarlier(answer === null)
        design.start(revisionId) // it says itself how it went
      },
      describe: (error) => approveRefusal(error).text,
    })
  }

  const tryLater = () => {
    void stop.send((listener) => stopJob(job.id, listener), {
      went: (seen) => seen.cancelRequested || seen.state === 'cancelled',
      done: () => {
        setStopped(true)
      },
      describe: studioError,
    })
  }

  return { approved, earlier, stopped, approval, stop, design: design.action, approve, tryLater }
}
