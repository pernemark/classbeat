import type { ReactNode } from 'react'
import type { PendingMessage } from '../../api/pendingMessages'
import { NO_EXTRAS } from '../../api/readingExtras'
import type { useReading } from '../../hooks/composer/useReading'
import type { useSendMessage } from '../../hooks/composer/useSendMessage'
import type { WishBoxFlow } from '../../hooks/composer/useWishBox'
import type { ClassData } from '../../hooks/useClassData'
import type { useHandoff } from '../../hooks/useHandoff'
import { useT } from '../../i18n/I18n'
import { requestOf } from '../../lib/requestReading'
import { recallRequest } from '../../lib/startRequest'
import { ReadFailed } from '../ReadFailed'
import { ChatColumn } from './ChatColumn'
import { MusicSetup } from './MusicSetup'

/** The chat side of the composer workspace: the class's messages, its reading and the music question. */
export function WorkspaceChat({
  data: { summary, revisions, messages },
  handoff,
  reading,
  music,
  stored,
  sender,
  blocked,
  blockedSaid,
  step,
  box,
}: {
  data: ClassData
  handoff: ReturnType<typeof useHandoff>
  reading: ReturnType<typeof useReading>
  /** The song search has not started for this sketch: what it waits for. */
  music: Pick<Parameters<typeof MusicSetup>[0], 'gate' | 'decision' | 'setup' | 'reload'> | null
  stored: { pending: PendingMessage | null; failed: PendingMessage | null; held: boolean }
  sender: ReturnType<typeof useSendMessage>
  blocked: string | null
  blockedSaid: boolean
  step: ReactNode
  box: WishBoxFlow
}) {
  const t = useT()
  const classId = summary.id
  const request = requestOf(messages)
  return (
    <ChatColumn
      classId={classId}
      request={request}
      messages={messages.filter((m) => m.seq !== request?.seq && (request === null || m.jobId !== request.jobId))}
      numbers={new Map(revisions.map((r) => [r.id, r.number]))}
      items={handoff.phase === 'reading' ? null : (handoff.items ?? reading.items)}
      extras={handoff.phase === 'reading' ? NO_EXTRAS : handoff.items !== null ? handoff.extras : reading.extras}
      unread={
        // With no version yet `useHandoff` reads the same and says it itself.
        reading.failure !== null && reading.items === null && summary.currentRevisionId !== null ? (
          <ReadFailed failure={reading.failure} reading={reading.reading} onRetry={reading.retry} message={t('cw.readingFailed')} />
        ) : null
      }
      confirm={handoff.confirmation}
      music={
        music !== null ? (
          <MusicSetup classId={classId} {...music} words={request?.body ?? recallRequest(classId)?.request ?? null} pinned={reading.extras.pinnedSongs.length} />
        ) : null
      }
      stored={stored}
      send={{ run: sender.send, busy: sender.busy, error: sender.error }}
      blocked={blocked}
      blockedSaid={blockedSaid}
      step={step}
      box={box}
    />
  )
}
