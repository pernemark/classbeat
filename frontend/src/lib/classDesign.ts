// Where a class is before it has a version (pure): the job the class page shows in place, and the
// stage of the page. A design with no version yet is shown in place, not on the job page (MA3), and
// so is a song job (MA4): its list waits for approval right there.

import type { ClassSummary } from '../api/classes'
import { isSongKind } from '../api/songs'

export function classDesign({ currentRevisionId, openJob }: Pick<ClassSummary, 'currentRevisionId' | 'openJob'>) {
  const design =
    (currentRevisionId === null && openJob?.kind === 'design_draft') || (openJob !== null && isSongKind(openJob.kind))
      ? openJob
      : null
  // Before the first version the page uses the whole screen (owner, 2026-11-28): the reading while
  // nothing is designing, the progress and "Steer the design" while the first design runs.
  const planning = currentRevisionId === null && design === null
  const designingFirst = currentRevisionId === null && design !== null
  const early = planning ? ('reading' as const) : designingFirst ? (isSongKind(design.kind) ? ('songs' as const) : ('designing' as const)) : null
  return { design, planning, early }
}
