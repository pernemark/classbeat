import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { EditorBlock } from '../../lib/editor/blocks'
import { EditorTimeline } from './EditorTimeline'

// A drag belongs to the pointer that began it. A pen and a finger are both primary pointers, so
// `isPrimary` does not tell them apart.

const BLOCKS = [0, 1, 2].map((index) => ({
  index, segment: 0, interval: index, segmentName: 'S', segmentKind: 'main', sec: 600, startMs: index * 600_000, endMs: (index + 1) * 600_000, zone: 3, game: null, ftpTest: false,
}) as unknown as EditorBlock)
const noop = () => undefined

function timeline(onDrag: (index: number, delta: number) => void, disabled = false) {
  return (
    <EditorTimeline
      blocks={BLOCKS} totalMs={1_800_000} marks={BLOCKS.map(() => ({ lock: null, overrides: {}, anchors: {} }))} clips={[]} selected={null}
      onSelect={noop} onDrag={onDrag} cursorMs={null} onAudition={noop} focusPiece={null} onFocusPiece={noop} disabled={disabled}
    />
  )
}

function open() {
  vi.spyOn(SVGElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 720 } as DOMRect)
  vi.spyOn(Element.prototype, 'setPointerCapture').mockReturnValue(undefined) // jsdom knows no pen or finger
  const onDrag = vi.fn()
  const view = render(timeline(onDrag))
  const [first, second] = screen.getAllByRole('slider') as [HTMLElement, HTMLElement]
  return { onDrag, first, second, rerender: (disabled: boolean) => { view.rerender(timeline(onDrag, disabled)) } }
}

const PEN = { pointerId: 1, isPrimary: true, pointerType: 'pen' }
const FINGER = { pointerId: 2, isPrimary: true, pointerType: 'touch' }

describe('a drag on the editor’s timeline', () => {
  it.each([[PEN, FINGER], [FINGER, PEN]])('stays with the pointer that began it', (one, other) => {
    const { onDrag, first, second } = open()
    fireEvent.pointerDown(first, { ...one, clientX: 100 })
    fireEvent.pointerMove(first, { ...one, clientX: 110 })
    // The other pointer presses, moves and lets go, on another grip and on the same one.
    for (const grip of [second, first]) {
      fireEvent.pointerDown(grip, { ...other, clientX: 300 })
      fireEvent.pointerMove(grip, { ...other, clientX: 400 })
      fireEvent.pointerUp(grip, { ...other, clientX: 400 })
    }
    fireEvent.blur(first) // the other's tap takes the focus
    expect(onDrag).not.toHaveBeenCalled()
    fireEvent.pointerMove(first, { ...one, clientX: 120 })
    fireEvent.pointerUp(first, { ...one, clientX: 120 })
    expect(onDrag).toHaveBeenCalledTimes(1)
    expect(onDrag).toHaveBeenCalledWith(0, Math.round((20 / 704) * 1800))
  })

  it('takes a new press after a drag that lost its pointer or its grip', () => {
    const { onDrag, first, rerender } = open()
    fireEvent.pointerDown(first, { ...PEN, clientX: 100 })
    fireEvent.lostPointerCapture(first, PEN)
    fireEvent.pointerDown(first, { ...FINGER, clientX: 100 })
    rerender(true)
    rerender(false)
    const again = screen.getAllByRole('slider')[1]!
    fireEvent.pointerDown(again, { ...PEN, clientX: 100 })
    fireEvent.pointerMove(again, { ...PEN, clientX: 110 })
    fireEvent.pointerUp(again, { ...PEN, clientX: 110 })
    expect(onDrag.mock.calls.map(([index]) => index as number)).toEqual([1])
  })
})

// #1688: the number of the hovered or focused song was 4.25:1 in the light theme and 2.72:1 in the dark.
it('turns the focused song over: ground text on a whole fill (rideContrast.test.ts measures the pair)', () => {
  const clips = [{ piece: 0, label: 'One', startMs: 0, endMs: 200_000 }] as unknown as Parameters<typeof EditorTimeline>[0]['clips']
  const drawn = (focusPiece: number | null) => {
    const { container, unmount } = render(
      <EditorTimeline blocks={BLOCKS} totalMs={1_800_000} marks={BLOCKS.map(() => ({ lock: null, overrides: {}, anchors: {} }))} clips={clips} selected={null} onSelect={noop} onDrag={noop} cursorMs={null} onAudition={noop} focusPiece={focusPiece} onFocusPiece={noop} disabled={false} />,
    )
    const song = container.querySelector('[data-piece="0"]') as SVGElement
    const seen = { box: song.getAttribute('class') ?? '', opacity: song.getAttribute('fill-opacity'), number: song.nextElementSibling?.getAttribute('class') ?? '' }
    unmount()
    return seen
  }
  const focused = drawn(0)
  expect(focused.opacity).toBe('1')
  expect(focused.box).toContain('fill-ride-label')
  expect(focused.number).toContain('fill-ride-ground')
  const plain = drawn(null)
  expect(plain.box).toContain('fill-ride-grid')
  expect(plain.number).toContain('fill-ride-ink')
})
