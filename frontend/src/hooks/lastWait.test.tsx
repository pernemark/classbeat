import { act, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode, useEffect, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Listener } from '../api/deadline'
import { useWrite } from './useWrite'

// A press waits before its request goes out, at last for the session read before the write. It is sent after
// that, also when the user moved on meanwhile: they asked for it. What keeps it back (`Listener.still`): a newer
// press took its place, or the part it was pressed in is gone and it said that it goes with it (`whileShown`).

const sent = vi.fn<(what: string) => void>()
const results: string[] = []
let ready: (() => void)[] = []

/** As `api/client.ts` sends: it waits, asks `still`, and sends. */
const task = (what: string) => async (listener: Listener) => {
  await new Promise<void>((resolve) => ready.push(resolve))
  listener.still?.()
  sent(what)
  return what
}
const step = (what: () => void) =>
  act(async () => {
    what()
    await Promise.resolve()
  })
const goOn = (nth = 0) => step(() => { ready[nth]?.() })
const go = (path: string) => { window.history.replaceState(null, '', path) }

let write!: ReturnType<typeof useWrite>
function Form({ whileShown, onPress }: { whileShown?: boolean; onPress?: () => void }) {
  const own = useWrite({ repeat: true })
  useEffect(() => {
    write = own
  })
  const press = (what: string) => {
    void own.send(task(what), { describe: () => 'refused', whileShown }).then((how) => results.push(how))
    onPress?.()
  }
  return (
    <>
      <button onClick={() => { press('one') }}>One</button>
      <button onClick={() => { press('two') }}>Two</button>
      <p>{own.error}</p>
    </>
  )
}
/** A dialog that closes at the press. */
function Closing({ whileShown }: { whileShown?: boolean }) {
  const [open, setOpen] = useState(true)
  return open ? <Form whileShown={whileShown} onPress={() => { setOpen(false) }} /> : <p>closed</p>
}
const click = (name: string) => step(() => { fireEvent.click(screen.getByRole('button', { name })) })
const show = (node: ReactNode) => render(node, { wrapper: StrictMode })

beforeEach(() => {
  sent.mockClear()
  results.length = 0
  ready = []
  go('/en/classes/c1')
})
afterEach(() => { go('/') })

it.each([undefined, true])('a press whose part of the page stays is sent (whileShown: %s)', async (whileShown) => {
  show(<Form whileShown={whileShown} />)
  await click('One')
  await goOn()
  expect(sent).toHaveBeenCalledExactlyOnceWith('one')
  expect(results).toEqual(['done'])
})

it.each([
  [undefined, 1],
  [true, 0],
])('a press whose page was left (whileShown: %s) is sent %i times, and says nothing', async (whileShown, times) => {
  const { unmount } = show(<Form whileShown={whileShown} />)
  await click('One')
  go('/en/classes')
  unmount()
  await goOn()
  expect(sent).toHaveBeenCalledTimes(times)
  expect(results).toEqual(['stale'])
})

it('a press is sent, and so is the one after coming back: what makes them one is the key or the server', async () => {
  const { unmount } = show(<Form />)
  await click('One')
  unmount()
  show(<Form />)
  await click('Two')
  await goOn(1)
  await goOn(0)
  expect(sent.mock.calls.flat()).toEqual(['two', 'one'])
  expect(results).toEqual(['done', 'stale'])
})

it.each([
  [undefined, 1],
  [true, 0],
])('a dialog that closes at the press (whileShown: %s) sends it %i times', async (whileShown, times) => {
  show(<Closing whileShown={whileShown} />)
  await click('One')
  expect(screen.getByText('closed')).toBeInTheDocument()
  await goOn()
  expect(sent).toHaveBeenCalledTimes(times)
})

it.each([undefined, true])('a replaced press is not sent, and says nothing (whileShown: %s)', async (whileShown) => {
  let late!: Listener
  const first = async (listener: Listener) => {
    late = listener
    return task('one')(listener)
  }
  show(<Form whileShown={whileShown} />)
  await step(() => { void write.send(first, { whileShown }).then((how) => results.push(how)) })
  await step(() => { late(true) })
  await click('Two')
  await goOn(1)
  await goOn(0)
  expect(sent.mock.calls.flat()).toEqual(['two'])
  expect(results).toEqual(['done', 'stale'])
  expect(screen.queryByText('refused')).toBeNull()
})

it('a write that the page has settled by itself is not sent any more', async () => {
  show(<Form />)
  await click('One')
  await step(() => { write.settle() })
  await goOn()
  expect(sent).not.toHaveBeenCalled()
})

it('a send from an effect goes out once when the effect runs again, as under StrictMode', async () => {
  function Auto({ round }: { round: number }) {
    const { send } = useWrite()
    useEffect(() => {
      void send(task('auto'), { whileShown: true }).then((how) => results.push(how))
    }, [send, round])
    return null
  }
  const { rerender } = show(<Auto round={1} />)
  rerender(<Auto round={2} />)
  await goOn()
  expect(ready).toHaveLength(1)
  expect(sent).toHaveBeenCalledExactlyOnceWith('auto')
  expect(results).toContain('done')
})
