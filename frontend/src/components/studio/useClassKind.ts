import { ApiError } from '../../api/client'
import type { ClassSummary } from '../../api/classes'
import { getJob } from '../../api/jobs'
import { STUDIO_KIND } from '../../api/studioSongs'
import { useRead, type Read } from '../../hooks/useRead'
import { isStudio, type StudioView } from './useStudioTimeline'

/** `detecting`: not known (loading, or not readable), so the legacy song panels wait (they would ask for a list a studio class lacks). */
export type ClassKind = 'detecting' | 'studio' | 'other'

/**
 * Whether the class is a studio class: it has a studio draft (ready, or its music changed), or
 * its approved song list was made by a `studio_songs` job and the design never started. The
 * legacy song panels do not apply to it; the studio panel covers its songs. A failed timeline read
 * says neither: the studio panel, which made it, has the retry. A job read that brings nothing
 * comes with `unread` for the retry. This is the one read of the approved list's job.
 */
export function useClassKind(summary: ClassSummary, view: StudioView): { kind: ClassKind; unread: Read<boolean> | null } {
  const { state, jobId } = summary.songs
  const probe = view.status === 'done' && view.kind === 'no_draft' && state === 'approved' ? jobId : null
  const read = useRead(
    async (signal) => {
      try {
        return (await getJob(probe ?? '', signal)).kind === STUDIO_KIND
      } catch (error) {
        // A job the server no longer keeps says nothing about a studio.
        if (error instanceof ApiError && error.status === 404) return false
        throw error
      }
    },
    probe ?? '',
    probe !== null,
  )
  const kind = (): ClassKind => {
    if (view.status === 'loading' || view.status === 'failed') return 'detecting'
    if (isStudio(view)) return 'studio'
    if (probe === null) return 'other'
    // With nothing read it counts as not a studio class, as most are; `unread` offers the read again.
    if (read.data === undefined) return read.failure === null ? 'detecting' : 'other'
    return read.data ? 'studio' : 'other'
  }
  return { kind: kind(), unread: probe !== null && read.data === undefined ? read : null }
}
