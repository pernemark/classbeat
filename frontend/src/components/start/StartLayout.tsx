import type { ReactNode } from 'react'
import { StartAside } from './StartAside'

/**
 * The start screens' places (#1662): the form's top with "What happens next" beside it on a wide
 * screen, the ride under both across the page, and the notes under the ride. On a phone they follow
 * one another, so that the ride comes right after the button.
 */
export function StartLayout({ top, ride, children }: { top: ReactNode; ride: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_21.5rem] lg:items-start lg:gap-x-8">
      <div className="flex min-w-0 flex-col gap-3 lg:col-start-1 lg:row-start-1">{top}</div>
      <div className="min-w-0 lg:col-span-2 lg:row-start-2">{ride}</div>
      <div className="flex min-w-0 flex-col gap-3 lg:col-start-1 lg:row-start-3">{children}</div>
      <div className="min-w-0 lg:col-start-2 lg:row-start-1">
        <StartAside />
      </div>
    </div>
  )
}
