import { render, screen } from '@testing-library/react'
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

// jsdom has no layout: each radio is 100 x 44; `places` says where it is, as [left, top]. A re-render
// stands for the resize observer, which calls the same placement (the test stub never fires).
let places: Record<string, [number, number]>

const rect = (left: number, top: number, width: number, height: number) => new DOMRect(left, top, width, height)

beforeEach(() => {
  places = { a: [4, 4], b: [108, 4], c: [4, 52] }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const place = places[(this as HTMLElement).dataset.value ?? '']
    return place ? rect(place[0], place[1], 100, 44) : rect(0, 0, 212, 100)
  })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(212)
})
afterEach(() => {
  vi.restoreAllMocks()
})

function Harness({ start = 'a', disabled = false }: { start?: string; disabled?: boolean; turn?: number }) {
  const [value, setValue] = useState(start)
  const options = OPTIONS.map((o) => ({ ...o, disabled: disabled && o.value === start }))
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

  it('keeps gliding when placed again in the same layout, and jumps when the layout moves', async () => {
    const view = render(<Harness />)
    let turn = 0
    const redraw = () => {
      view.rerender(<Harness turn={++turn} />)
    }
    await pick('B')
    redraw()
    expect(pill().dataset.dir).toBe('right')
    places.b = [60, 4]
    redraw()
    expect(pill().style.left).toBe('60px')
    expect(pill()).not.toHaveAttribute('data-dir')
  })

  it('is not there when nothing is selected', () => {
    render(<Harness start="" />)
    expect(pill().hidden).toBe(true)
    expect(screen.getByRole('radiogroup')).not.toHaveAttribute('data-pill')
  })

  it('leaves the selected look to the option while nothing is laid out, and takes over once it is', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(0)
    const view = render(<Harness />)
    const redraw = () => {
      view.rerender(<Harness turn={1} />)
    }
    expect(pill().hidden).toBe(true)
    expect(screen.getByRole('radiogroup')).not.toHaveAttribute('data-pill')
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(212)
    redraw()
    expect(pill().hidden).toBe(false)
    expect(pill()).not.toHaveAttribute('data-dir')
  })

  it('is dimmed with a disabled selected option', () => {
    render(<Harness disabled />)
    expect(pill()).toHaveAttribute('data-disabled')
  })

  it('renders on the server with the option selected and no style attribute', () => {
    const html = renderToString(<SegmentedControl aria-label="Pick" options={OPTIONS} value="a" onValueChange={() => undefined} />)
    expect(html).not.toMatch(/style=|data-pill|data-dir/)
    expect(html).toMatch(/<span hidden="" aria-hidden="true" class="seg-pill">/)
    expect(html).toContain('aria-checked:bg-surface')
  })
})
