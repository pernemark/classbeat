import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as rideReader from '../lib/rideReader'
import type { RideReader } from '../lib/rideReader'
import { recallWords } from '../lib/waitingWords'
import { setDocumentLoader } from '../router/Router'
import { fakeApi } from '../test/fakeApi'
import { renderAt } from '../test/render'

// #1663: the front page's reader is a chunk of its own. Late or lost, the box works all the same. The real chunk
// is e2e/tests/front-page-reader.spec.ts.

const loadReader = vi.hoisted(() => vi.fn<() => Promise<unknown>>())
vi.mock('../components/landing/loadReader', () => ({ loadReader }))

const box = () => screen.getByLabelText<HTMLTextAreaElement>('Describe your class')
const write = (words: string) => {
  fireEvent.change(box(), { target: { value: words } })
}
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)))
const EXAMPLE = 'An example, not your class.'

let went: string[] = []
beforeEach(() => {
  went = []
  loadReader.mockReset()
  setDocumentLoader((target) => went.push(target))
  fakeApi({})
})
afterEach(() => {
  setDocumentLoader(null)
  cleanup()
  window.localStorage.clear()
})

describe('while the reader is on its way', () => {
  it('is typed in as usual, over the example; then what is in the box at that moment is read, in the same box', async () => {
    let arrive: (reader: RideReader) => void = () => undefined
    loadReader.mockReturnValue(
      new Promise((resolve) => {
        arrive = resolve
      }),
    )
    renderAt('/')
    const area = box()
    area.focus()
    write('two climbs')
    write('30 minutes, two climbs, hard')
    area.setSelectionRange(3, 5)
    await settle()
    expect(screen.getByText(EXAMPLE)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'So far' })).toBeNull()
    await act(async () => {
      arrive(rideReader)
      await Promise.resolve()
    })
    expect(await screen.findByRole('button', { name: 'Change 30 min' })).toBeInTheDocument()
    expect(screen.queryByText(EXAMPLE)).toBeNull()
    expect(box()).toBe(area)
    expect(area).toHaveFocus()
    expect([area.selectionStart, area.selectionEnd]).toEqual([3, 5])
    expect(loadReader).toHaveBeenCalledTimes(1)
  })

  it('is asked for once: after the first paint, or at the first focus or key when that comes first', async () => {
    loadReader.mockReturnValue(new Promise(() => undefined))
    renderAt('/')
    expect(loadReader).not.toHaveBeenCalled()
    await settle()
    expect(loadReader).toHaveBeenCalledTimes(1)
    cleanup()
    for (const first of [() => { box().focus() }, () => { write('a') }]) {
      loadReader.mockClear()
      renderAt('/')
      act(first)
      expect(loadReader).toHaveBeenCalledTimes(1)
      await settle()
      write('ab')
      expect(loadReader).toHaveBeenCalledTimes(1)
      cleanup()
    }
  })
})

describe('when the reader does not load', () => {
  it('says nothing, keeps the words on the press, and asks once more at the next key only', async () => {
    loadReader.mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'))
    renderAt('/')
    await settle()
    expect(loadReader).toHaveBeenCalledTimes(1)
    act(() => {
      box().focus()
    })
    await settle()
    expect(loadReader).toHaveBeenCalledTimes(1)
    for (const words of ['two', 'two climbs', 'two climbs, hard']) {
      write(words)
      await settle()
    }
    expect(loadReader).toHaveBeenCalledTimes(2)
    expect(box()).toHaveValue('two climbs, hard')
    expect(screen.getByText(EXAMPLE)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: 'Join by invite' }))
    expect(went).toEqual(['/en/signup'])
    expect(recallWords()).toBe('two climbs, hard')
  })

  it('reads the words when the second try brings it', async () => {
    loadReader.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(rideReader)
    renderAt('/')
    await settle()
    write('two climbs')
    expect(await screen.findByRole('button', { name: 'Change 2 climbs' })).toBeInTheDocument()
  })
})
