import { useContext } from 'react'
import { RidePartContext } from './rideContext'

// A button does not take its type from what it stands in by itself.
const TYPE = '[font-family:inherit] [font-size:inherit] [font-stretch:inherit] [letter-spacing:inherit] [line-height:inherit] [word-spacing:inherit]'

/**
 * A part's name in the list of parts: pressing it moves the ride's place there, and the place's part is marked.
 * It is text first: it has the type of the text around it, breaks as text and is printed as text, and its
 * 44 px to press take no more room in the row than the text does (the margin takes the padding back).
 */
export function PartName({ index, name, className }: { index: number; name: string; className: string }) {
  const parts = useContext(RidePartContext)
  if (parts === null) return <span className={className}>{name}</span>
  const current = parts.part === index
  return (
    <button
      type="button"
      aria-current={current ? 'true' : undefined}
      className={`${TYPE} -my-3 inline-block min-h-11 max-w-full cursor-pointer border-0 bg-transparent px-0 py-3 text-left break-words text-text underline underline-offset-4 print:no-underline ${current ? 'decoration-4' : 'decoration-1'} ${className}`}
      onClick={() => {
        parts.goTo(index)
      }}
    >
      {current ? <span aria-hidden="true" data-screen-only="">▸&nbsp;</span> : null}
      {name}
    </button>
  )
}
