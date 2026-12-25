import { useContext } from 'react'
import { RidePartContext } from './rideContext'

/** A part's name in the list of parts: pressing it moves the ride's place there, and the place's part is marked. */
export function PartName({ index, name, className }: { index: number; name: string; className: string }) {
  const parts = useContext(RidePartContext)
  if (parts === null) return <span className={className}>{name}</span>
  const current = parts.part === index
  return (
    <button
      type="button"
      aria-current={current ? 'true' : undefined}
      className={`inline-flex min-h-11 cursor-pointer items-center border-0 bg-transparent p-0 text-left text-text underline underline-offset-4 ${current ? 'decoration-4' : 'decoration-1'} ${className}`}
      onClick={() => {
        parts.goTo(index)
      }}
    >
      {current ? <span aria-hidden="true">▸&nbsp;</span> : null}
      {name}
    </button>
  )
}
