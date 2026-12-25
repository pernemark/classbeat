import { act, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode, useEffect, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Listener } from '../api/deadline'
import { useWrite, type WriteOptions } from './useWrite'

// A press waits before its request goes out, at last for the session read before every write. What makes it
// not go out any more (`holdBack`, `Listener.still`), and what must not: the user still wants it then.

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
function Form({ holdBack, onPress }: { holdBack: WriteOptions['holdBack']; onPress?: () => void }) {
  const own = useWrite({ repeat: true, holdBack })
  useEffect(() => {
    write = own
  })
  const press = (what: string) => {
    void own.send(task(what), { describe: () => 'refused' }).then((how) => results.push(how))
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
function Closing({ holdBack }: { holdBack: WriteOptions['holdBack'] }) {
  const [open, setOpen] = useState(true)
  return open ? <Form holdBack={holdBack} onPress={() => { setOpen(false) }} /> : <p>closed</p>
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

it.each(['left', 'closed'] as const)('%s: a press whose part of the page stays is sent', async (holdBack) => {
  show(<Form holdBack={holdBack} />)
  await click('One')
  await goOn()
  expect(sent).toHaveBeenCalledExactlyOnceWith('one')
  expect(results).toEqual(['done'])
})

it.each(['left', 'closed'] as const)('%s: a press whose page was left is not sent', async (holdBack) => {
  const { unmount } = show(<Form holdBack={holdBack} />)
  await click('One')
  go('/en/classes')
  unmount()
  await goOn()
  expect(sent).not.toHaveBeenCalled()
  expect(results).toEqual(['stale'])
})

it('is not sent either when the user is back by then', async () => {
  const { unmount } = show(<Form holdBack="left" />)
  await click('One')
  go('/en/classes')
  unmount()
  go('/en/classes/c1')
  await goOn()
  expect(sent).not.toHaveBeenCalled()
})

it('a dialog that closes at the press sends it, and one that holds it back does not', async () => {
  show(<Closing holdBack="left" />)
  await click('One')
  expect(screen.getByText('closed')).toBeInTheDocument()
  await goOn()
  expect(sent).toHaveBeenCalledExactlyOnceWith('one')

  show(<Closing holdBack="closed" />)
  await click('One')
  await goOn(1)
  expect(sent).toHaveBeenCalledTimes(1)
})

it('a closed dialog whose page is left afterwards sends nothing', async () => {
  show(<Closing holdBack="left" />)
  await click('One')
  go('/en/account')
  await goOn()
  expect(sent).not.toHaveBeenCalled()
})

it('another language is the same page', async () => {
  show(<Closing holdBack="left" />)
  await click('One')
  go('/sv/classes/c1')
  await goOn()
  expect(sent).toHaveBeenCalledExactlyOnceWith('one')
})

it.each(['left', 'closed', undefined] as const)('%s: a replaced press is sent only where nothing is held back, and says nothing', async (holdBack) => {
  let late!: Listener
  const first = async (listener: Listener) => {
    late = listener
    return task('one')(listener)
  }
  show(<Form holdBack={holdBack} />)
  await step(() => { void write.send(first).then((how) => results.push(how)) })
  await step(() => { late(true) })
  await click('Two')
  await goOn(1)
  await goOn(0)
  expect(sent.mock.calls.flat()).toEqual(holdBack === undefined ? ['two', 'one'] : ['two'])
  expect(results).toEqual(['done', 'stale'])
  expect(screen.queryByText('refused')).toBeNull()
})

it('a write that the page has settled by itself is not sent any more', async () => {
  show(<Form holdBack="left" />)
  await click('One')
  await step(() => { write.settle() })
  await goOn()
  expect(sent).not.toHaveBeenCalled()
})

it('a send from an effect goes out once when the effect runs again, as under StrictMode', async () => {
  function Auto({ round }: { round: number }) {
    const { send } = useWrite({ holdBack: 'closed' })
    useEffect(() => {
      void send(task('auto')).then((how) => results.push(how))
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

it('without it every press is sent, wherever the user is by then', async () => {
  const { unmount } = show(<Form holdBack={undefined} />)
  await click('One')
  go('/en/account')
  unmount()
  await goOn()
  expect(sent).toHaveBeenCalledExactlyOnceWith('one')
})
