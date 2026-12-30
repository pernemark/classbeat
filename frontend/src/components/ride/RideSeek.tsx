import { useContext, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { useT } from '../../i18n/I18n'
import { keyTarget, placeAt } from '../../lib/ride/place_calc'
import { placeText } from '../../lib/ride/placeWords'
import { RideStateContext } from './rideContext'

/** How far a finger moves sideways before it takes the place; up and down it scrolls the page. */
const DRAG_PX = 8

/**
 * The place on the ride and what moves it: a finger, the mouse or the keys. It lies over the chart's
 * plot. For a screen reader it is one slider with the whole text of the place; while rehearsing it
 * keeps still, so that nothing is read out as the class runs past.
 */
export function RideSeek({ title }: { title: string }) {
  const t = useT()
  const state = useContext(RideStateContext)
  const slider = useRef<HTMLInputElement>(null)
  const finger = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null)
  if (state === null) return null
  const { ride, at, from, take } = state
  const place = placeAt(ride, at)
  if (place === null) return null

  const moveTo = (event: PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect()
    if (box.width > 0) take(((event.clientX - box.left) / box.width) * ride.total)
  }
  const grab = (event: PointerEvent) => {
    event.currentTarget.setPointerCapture?.(event.pointerId)
    moveTo(event)
  }
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return
    const touch = event.pointerType === 'touch'
    finger.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: !touch }
    if (touch) return
    // The browser would move the focus to the body after this; the keys go on from the same place.
    event.preventDefault()
    slider.current?.focus({ preventScroll: true })
    grab(event)
  }
  const move = (event: PointerEvent) => {
    const held = finger.current
    if (held === null || held.id !== event.pointerId) return
    if (!held.dragging) {
      const [dx, dy] = [Math.abs(event.clientX - held.x), Math.abs(event.clientY - held.y)]
      if (dx < DRAG_PX || dx <= dy) return
      held.dragging = true
      grab(event)
      return
    }
    moveTo(event)
  }
  const up = (event: PointerEvent) => {
    // A tap: it did not scroll and did not drag.
    if (finger.current?.id === event.pointerId && !finger.current.dragging) moveTo(event)
    finger.current = null
  }
  const keys = (event: KeyboardEvent) => {
    // With Alt, Ctrl or Meta the key is the browser's (Alt and Left goes back).
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const next = keyTarget(ride, at, event.key)
    if (next === null) return
    event.preventDefault()
    take(next)
  }
  const still = from ?? at
  const percent = `${String((at / ride.total) * 100)}%`
  return (
    <div
      className="ride-seek absolute inset-0 cursor-ew-resize touch-pan-y touch-pinch-zoom select-none"
      data-testid="ride-seek"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        finger.current = null
      }}
    >
      <input
        ref={slider}
        type="range"
        className="pointer-events-none absolute inset-0 m-0 h-full w-full opacity-0"
        min={0}
        max={Math.max(ride.total - 1, 0)}
        step={1}
        value={Math.floor(still)}
        aria-label={t('place.slider', { title })}
        aria-valuetext={from === null ? placeText(place, at, ride.total, state.running) : t('place.rehearsing')}
        onKeyDown={keys}
        onChange={(event) => {
          // Only assistive technology sets the value itself: the keys and the pointer are taken above.
          take(Number(event.target.value))
        }}
      />
      {/* Drawn with attributes, not `style`: the ride's drawing carries none (ADR 0030 and the CSP). It ends on
          the time axis, above the minute labels. */}
      <svg aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[calc(100%-1.75rem)] w-full overflow-visible">
        <rect data-testid="ride-head" x={percent} width="3" height="100%" transform="translate(-1.5 0)" className="ride-head fill-ride-ink" />
        <circle cx={percent} cy="100%" r="9" strokeWidth="2" className="fill-ride-ink stroke-ride-ground" />
      </svg>
    </div>
  )
}
