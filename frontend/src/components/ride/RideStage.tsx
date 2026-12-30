import { useContext, type ReactNode } from 'react'
import { RideStateContext } from './rideContext'
import { RideControls } from './RideControls'
import { RideLight } from './RideLight'
import { useStopWhenHidden } from './useStopWhenHidden'

const nothing = () => undefined
const nowhere = { current: null }

/** The light, the ride, its buttons and what changes its parts (`PartTools`), as one block inside a `RideProvider`. */
export function RideStage({ children, tools = null }: { children: ReactNode; tools?: ReactNode }) {
  const state = useContext(RideStateContext)
  useStopWhenHidden(state?.stage ?? nowhere, state?.stop ?? nothing)
  return (
    <div ref={state?.stage} className="flex min-w-0 scroll-mt-sticky flex-col gap-1 sm:gap-2">
      <RideLight />
      {children}
      <RideControls />
      {/* Nothing in it means anything on paper (styles/print.css). */}
      {tools === null ? null : (
        <div data-screen-only="" className="min-w-0 empty:hidden">
          {tools}
        </div>
      )}
    </div>
  )
}
