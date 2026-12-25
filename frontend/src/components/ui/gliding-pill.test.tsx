import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SegmentedControl } from './segmented-control'

const OPTIONS = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
  { value: 'c', label: 'C' },
]

// jsdom has no layout: each radio is 100 x 44; `places` says where it is, as [left, top].
let places: Record<string, [number, number]>
// An ancestor's scale, and whether the group is laid out at all.
let scale: number
let shown: boolean

/** Stands for the browser's observer: a test reports a resize with `resize()`. */
class CapturingObserver {
  static all: CapturingObserver[] = []
  observed: Element[] = []
  disconnected = false
  callback: () => void
  constructor(callback: () => void) {
    this.callback = callback
    CapturingObserver.all.push(this)
  }
  observe = (element: Element) => {
    this.observed.push(element)
  }
  unobserve = () => undefined
  disconnect = () => {
    this.disconnected = true
  }
}
const live = () => CapturingObserver.all.filter((o) => !o.disconnected)
/** Reports a resize to the live observers, with no re-render. */
const resize = () => {
  act(() => {
    for (const observer of live()) observer.callback()
  })
}

const rect = (left: number, top: number, width: number, height: number) => new DOMRect(left, top, width, height)

beforeEach(() => {
  places = { a: [4, 4], b: [108, 4], c: [4, 52] }
  scale = 1
  shown = true
  CapturingObserver.all = []
  vi.stubGlobal('ResizeObserver', CapturingObserver)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const place = places[(this as HTMLElement).dataset.value ?? '']
    const box = place ? rect(place[0], place[1], 100, 44) : rect(0, 0, 212, 100)
    return rect(box.x * scale, box.y * scale, shown ? box.width * scale : 0, box.height * scale)
  })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => (shown ? 212 : 0))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function Harness({ start = 'a', disabled = false, count = 3 }: { start?: string; disabled?: boolean; count?: number }) {
  const [value, setValue] = useState(start)
  const options = OPTIONS.slice(0, count).map((o) => ({ ...o, disabled: disabled && o.value === start }))
  return <SegmentedControl aria-label="Pick" options={options} value={value} onValueChange={setValue} />
}

const pill = () => document.querySelector<HTMLElement>('.seg-pill') as HTMLElement
const pick = (name: string) => userEvent.click(screen.getByRole('radio', { name }))

describe('the gliding pill', () => {
  it('is placed on the selected option without a direction on first render', () => {
    render(<Harness start="b" />)
    expect(pill().hidden).toBe(false)
    expect(pill().style.left).toBe('108px')
    expect(pill().style.right).toBe('4px')
    expect(pill().style.top).toBe('4px')
    expect(pill().style.height).toBe('44px')
    expect(pill()).not.toHaveAttribute('data-dir')
    expect(pill()).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('radiogroup')).toHaveAttribute('data-pill')
  })

  it('glides both ways along a row and jumps to another row', async () => {
    render(<Harness />)
    await pick('B')
    expect(pill().dataset.dir).toBe('right')
    expect(pill().style.left).toBe('108px')
    await pick('A')
    expect(pill().dataset.dir).toBe('left')
    await pick('C')
    expect(pill()).not.toHaveAttribute('data-dir')
    expect(pill().style.top).toBe('52px')
    await pick('B')
    expect(pill()).not.toHaveAttribute('data-dir')
  })

  it('keeps gliding when an observer reports the same layout, and jumps when the layout moves', async () => {
    render(<Harness />)
    await pick('B')
    resize()
    expect(pill().dataset.dir).toBe('right')
    places.b = [60, 52]
    expect(pill().style.left).toBe('108px')
    resize()
    expect(pill().style.left).toBe('60px')
    expect(pill().style.right).toBe('52px')
    expect(pill().style.top).toBe('52px')
    expect(pill()).not.toHaveAttribute('data-dir')
  })

  it('watches the group and every option, follows a new option set and stops on unmount', () => {
    const view = render(<Harness />)
    const group = screen.getByRole('radiogroup')
    expect(live()).toHaveLength(1)
    expect(live()[0]?.observed).toEqual([group, ...screen.getAllByRole('radio')])
    // The same control with fewer options: not a new mount.
    view.rerender(<Harness count={2} />)
    expect(screen.getByRole('radiogroup')).toBe(group)
    expect(CapturingObserver.all).toHaveLength(2)
    expect(live()).toHaveLength(1)
    expect(live()[0]?.observed).toEqual([group, ...screen.getAllByRole('radio')])
    view.unmount()
    expect(live()).toHaveLength(0)
  })

  it('appears when a hidden group is shown, goes when it is hidden again and jumps back', async () => {
    shown = false
    render(<Harness />)
    const group = screen.getByRole('radiogroup')
    expect(pill().hidden).toBe(true)
    expect(group).not.toHaveAttribute('data-pill')
    shown = true
    resize()
    expect(pill().hidden).toBe(false)
    expect(group).toHaveAttribute('data-pill')
    await pick('B')
    expect(pill().dataset.dir).toBe('right')
    shown = false
    resize()
    expect(pill().hidden).toBe(true)
    expect(pill()).not.toHaveAttribute('data-dir')
    expect(group).not.toHaveAttribute('data-pill')
    // Shown again in the very same place: it is placed anew, not taken as already there.
    shown = true
    resize()
    expect(pill().hidden).toBe(false)
    expect(group).toHaveAttribute('data-pill')
    expect(pill()).not.toHaveAttribute('data-dir')
  })

  it('measures through an ancestor scale, and ignores rounding', () => {
    scale = 0.5
    render(<Harness start="b" />)
    expect(pill().style.left).toBe('108px')
    expect(pill().style.height).toBe('44px')
    scale = 1.005
    resize()
    expect(pill().style.left).toBe('108.54px')
  })

  it('is not there when nothing is selected', () => {
    render(<Harness start="" />)
    expect(pill().hidden).toBe(true)
    expect(screen.getByRole('radiogroup')).not.toHaveAttribute('data-pill')
  })

  it('is dimmed with a disabled selected option only', async () => {
    render(<Harness disabled />)
    expect(pill()).toHaveAttribute('data-disabled')
    await pick('B')
    expect(pill()).not.toHaveAttribute('data-disabled')
  })

  it('renders on the server with the option selected and no style attribute', () => {
    const html = renderToString(<SegmentedControl aria-label="Pick" options={OPTIONS} value="a" onValueChange={() => undefined} />)
    expect(html).not.toMatch(/style=|data-pill|data-dir/)
    expect(html).toMatch(/<span hidden="" aria-hidden="true" class="seg-pill">/)
    expect(html).toContain('aria-checked:bg-selected')
  })
})
