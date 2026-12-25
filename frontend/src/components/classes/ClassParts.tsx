import type { ClassSummary } from '../../api/classes'
import type { DraftSegment } from '../../api/draftTypes'
import type { PartEdits } from '../../hooks/ride/usePartEdits'
import { askFor } from '../../lib/ride/partWords'
import { PartTools } from '../ride/PartTools'

/** The controls of the part at the place on the class page, where the draft is there to edit (#1661). */
export function ClassParts({
  summary,
  segments,
  edits,
  behind,
  toSongs,
  onAsk,
}: {
  summary: ClassSummary
  segments: readonly DraftSegment[]
  edits: PartEdits
  /** MOWL has an earlier version. */
  behind: boolean
  /** The way to the Change songs panel; null where the class has none. */
  toSongs: (() => void) | null
  /** Writes a change in the chat's box; null where the chat takes none. */
  onAsk: ((text: string) => void) | null
}) {
  return (
    <PartTools
      segments={segments}
      edits={edits}
      wish={null}
      song={toSongs === null ? null : { kind: 'all', busy: false, press: toSongs }}
      behind={behind}
      fineTune={`/classes/${summary.id}/edit`}
      onAsk={
        onAsk === null
          ? null
          : (press, names) => {
              onAsk(askFor(press, names))
            }
      }
    />
  )
}
