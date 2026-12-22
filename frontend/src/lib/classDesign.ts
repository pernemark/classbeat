// Where a class is before it has a version (pure): the job the class page shows in place, and the
// stage of the page. A design with no version yet is shown in place, not on the job page (MA3), and
// so is a song job (MA4): its list waits for approval right there.

import type { ClassSummary } from '../api/classes'
import { isSongKind, PICK_KIND } from '../api/songs'

/** The job kinds whose completion is a class's first version (the backend's `FIRST_DESIGNS`). */
export const isFirstDesign = (kind: string) => kind === 'design_draft' || kind === PICK_KIND

/**
 * A first design that finished in front of the instructor, waiting for its chart. `from` is the
 * class as the page had it then; `revisionId` is the version the next read brought, once it has.
 */
export interface Arriving {
  from: ClassSummary
  revisionId: string | null
}

/**
 * What is left of `arriving` for the class as now read. The next read must bring the version, and
 * only that version is waited for: once the page shows the class without it, or another one, it is over.
 */
export function followArriving(arriving: Arriving | null, summary: ClassSummary): Arriving | null {
  if (arriving === null || summary === arriving.from) return arriving
  const current = summary.currentRevisionId
  if (arriving.revisionId === null) return current === null ? null : { ...arriving, revisionId: current }
  return current === arriving.revisionId ? arriving : null
}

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
