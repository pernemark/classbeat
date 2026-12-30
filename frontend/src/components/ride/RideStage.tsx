import { useContext, type ReactNode } from 'react'
import { RideStateContext } from './rideContext'
import { RideControls } from './RideControls'
import { RideLight } from './RideLight'
import { useStopWhenHidden } from './useStopWhenHidden'

const nothing = () => undefined
const nowhere = { current: null }

/** The light, the ride and its buttons, as one block inside a `RideProvider`. */
export function RideStage({ children }: { children: ReactNode }) {
  const state = useContext(RideStateContext)
  useStopWhenHidden(state?.stage ?? nowhere, state?.stop ?? nothing)
  return (
    <div ref={state?.stage} className="flex min-w-0 scroll-mt-sticky flex-col gap-1 sm:gap-2">
      <RideLight />
      {children}
      <RideControls />
    </div>
  )
}
