import { lazy, Suspense, type ComponentProps, type ReactNode } from 'react'
import { ChunkBoundary } from '../ChunkBoundary'

// The small parts of a class page that only a user with the player has, each loaded when it is first needed.
// A part whose chunk does not load says so in its own place (#1688): the class stays readable around it.

const Undecided = lazy(() => import('./UncertainPlayer').then((m) => ({ default: m.UncertainPlayer })))
const Notices = lazy(() => import('../classes/SendToPlayerNotices'))
const Sent = lazy(() => import('../classes/SendToPlayerNotices').then((m) => ({ default: m.PlayerSentState })))

function Part({ children }: { children: ReactNode }) {
  return (
    <ChunkBoundary>
      <Suspense fallback={null}>{children}</Suspense>
    </ChunkBoundary>
  )
}

export function UncertainPlayerPart(props: ComponentProps<typeof Undecided>) {
  return (
    <Part>
      <Undecided {...props} />
    </Part>
  )
}

export function SendNoticesPart(props: ComponentProps<typeof Notices>) {
  return (
    <Part>
      <Notices {...props} />
    </Part>
  )
}

export function SentStatePart(props: ComponentProps<typeof Sent>) {
  return (
    <Part>
      <Sent {...props} />
    </Part>
  )
}
