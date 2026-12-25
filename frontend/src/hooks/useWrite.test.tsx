import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { OutcomeUnknownError, SupersededError, type Listener } from '../api/deadline'
import { useWrite, type SendOptions, type Sent, type WriteOptions } from './useWrite'

/** A write the test answers itself. */
function request() {
  let listener!: Listener
  let resolve!: (answer: string) => void
  let reject!: (error: Error) => void
  const task = vi.fn((listen: Listener) => {
    listener = listen
    return new Promise<string>((yes, no) => {
      resolve = yes
      reject = no
    })
  })
  const step = (act_: () => void) =>
    act(async () => {
      act_()
      await Promise.resolve()
    })
  return {
    task,
    late: (is = true) => step(() => { listener(is) }),
    answer: (text = 'ok') => step(() => { resolve(text) }),
    fail: (error: Error) => step(() => { reject(error) }),
  }
}
function setUp(options?: WriteOptions) {
  const hook = renderHook(() => useWrite(options))
  const send = async (task: (listener: Listener) => Promise<string>, how: SendOptions<string> = {}) => {
    let sent!: Promise<Sent>
    await act(async () => {
      sent = hook.result.current.send(task, how)
      await Promise.resolve()
    })
    return () => sent
  }
  return { hook, send, now: () => hook.result.current }
}
const spies = () => ({ done: vi.fn(), stale: vi.fn(), spent: vi.fn(), unknown: vi.fn(), describe: vi.fn(() => 'no') })

describe('useWrite', () => {
  it('sends one at a time', async () => {
    const { send, now } = setUp({ repeat: true })
    const [first, second] = [request(), request()]
    await send(first.task)
    expect(now()).toMatchObject({ busy: true, open: true, unknown: false })
    expect(await (await send(second.task))()).toBe('shut')
    expect(second.task).not.toHaveBeenCalled()
    await first.answer()
    expect(now()).toMatchObject({ busy: false, open: false })
  })

  it('lets a write that must not be repeated go on waiting, and still uses its answer', async () => {
    const { send, now } = setUp()
    const [first, second] = [request(), request()]
    const how = spies()
    const sent = await send(first.task, how)
    await first.late()
    expect(now()).toMatchObject({ busy: true, unknown: true })
    expect(await (await send(second.task))()).toBe('shut')
    await first.answer('late')
    expect(await sent()).toBe('done')
    expect(how.done).toHaveBeenCalledExactlyOnceWith('late')
    expect(now()).toMatchObject({ busy: false, unknown: false })
  })

  it('stays shut when the answer of such a write is lost', async () => {
    const { send, now } = setUp()
    const one = request()
    const sent = await send(one.task)
    await one.fail(new OutcomeUnknownError())
    expect(await sent()).toBe('unknown')
    expect(now()).toMatchObject({ busy: true, unknown: true, error: null })
  })

  it('a newer send takes over: the older one is told as stale, answered or lost', async () => {
    const { send, now } = setUp({ repeat: true })
    const [a, b, c] = [request(), request(), request()]
    const [hows, sent] = [[spies(), spies(), spies()], [] as (() => Promise<Sent>)[]]
    for (const [i, one] of [a, b, c].entries()) {
      sent.push(await send(one.task, hows[i]))
      if (i < 2) await one.late()
    }
    await a.answer('old')
    await b.fail(new OutcomeUnknownError())
    expect(hows[0]?.stale).toHaveBeenCalledExactlyOnceWith({ answer: 'old' })
    expect(hows[1]?.stale).toHaveBeenCalledExactlyOnceWith(null)
    expect(hows[0]?.done).not.toHaveBeenCalled()
    expect(await sent[0]?.()).toBe('stale')
    expect(now()).toMatchObject({ busy: true, unknown: false })
    await c.answer()
    expect(hows[2]?.done).toHaveBeenCalledOnce()
  })

  it('an answer after the page is gone is stale', async () => {
    const { hook, send } = setUp()
    const one = request()
    const how = spies()
    await send(one.task, how)
    hook.unmount()
    await one.answer('gone')
    expect(how.done).not.toHaveBeenCalled()
    expect(how.stale).toHaveBeenCalledExactlyOnceWith({ answer: 'gone' })
  })

  it('says once that what it carried is spent: when late, not again when refused', async () => {
    const { send } = setUp({ repeat: true })
    const one = request()
    const how = spies()
    await send(one.task, how)
    expect(how.spent).not.toHaveBeenCalled()
    await one.late()
    await one.late(false)
    await one.fail(new ApiError(400, 'x', null, undefined))
    expect(how.spent).toHaveBeenCalledOnce()
  })

  it.each([
    ['lost', async (one: ReturnType<typeof request>) => { await one.fail(new OutcomeUnknownError()) }, true],
    ['late', async (one: ReturnType<typeof request>) => { await one.late() }, true],
    ['refused', async (one: ReturnType<typeof request>) => { await one.fail(new ApiError(400, 'x', null, undefined)) }, false],
    ['late, then refused', async (one: ReturnType<typeof request>) => { await one.late(); await one.fail(new ApiError(400, 'x', null, undefined)) }, false],
  ])('after a try that was %s, a refusal knows whether it may have gone through', async (_, end, doubt) => {
    const { send, now } = setUp({ repeat: true })
    const [first, second] = [request(), request()]
    const how = spies()
    await send(first.task)
    await end(first)
    const sent = await send(second.task, how)
    const refusal = new ApiError(400, 'invalid_token', null, undefined)
    await second.fail(refusal)
    expect(await sent()).toBe('refused')
    expect(how.describe).toHaveBeenCalledExactlyOnceWith(refusal, doubt)
    expect(now()).toMatchObject({ busy: false, unknown: false, error: 'no' })
  })

  it('stays busy until what follows is done, and works again when that fails', async () => {
    const { send, now } = setUp()
    const one = request()
    let end!: () => void
    await send(one.task, { done: () => new Promise((_, reject) => { end = () => { reject(new Error('after')) } }) })
    await one.answer()
    expect(now().busy).toBe(true)
    await act(async () => { end(); await Promise.resolve() })
    expect(now()).toMatchObject({ busy: false, open: false })
    expect(now().error).not.toBeNull()
  })

  it('says nothing about a request the page dropped itself', async () => {
    const { send, now } = setUp({ repeat: true })
    const one = request()
    const how = spies()
    const sent = await send(one.task, how)
    await one.fail(new SupersededError())
    expect(await sent()).toBe('stale')
    expect(how.describe).not.toHaveBeenCalled()
    expect(now()).toMatchObject({ busy: false, unknown: false, error: null })
  })

  it("with repeat 'lost' may be sent again only when no answer can come any more", async () => {
    const { send, now } = setUp({ repeat: 'lost' })
    const [first, second] = [request(), request()]
    await send(first.task)
    await first.late()
    expect(now()).toMatchObject({ busy: true, unknown: true, lost: false })
    expect(await (await send(second.task))()).toBe('shut')
    await first.fail(new OutcomeUnknownError())
    expect(now()).toMatchObject({ busy: false, unknown: true, lost: true })
    await send(second.task)
    expect(second.task).toHaveBeenCalledOnce()
    expect(now()).toMatchObject({ busy: true, unknown: false, lost: false })
  })

  it('once settled by the page it is over, and an answer that still comes is not used', async () => {
    const { hook, send, now } = setUp({ repeat: 'lost' })
    const [first, second] = [request(), request()]
    const how = spies()
    await send(first.task, how)
    await first.late()
    await act(async () => { hook.result.current.settle(); await Promise.resolve() })
    expect(now()).toMatchObject({ busy: false, open: false, unknown: false })
    await send(second.task)
    await first.answer('late')
    expect(how.done).not.toHaveBeenCalled()
    expect(now().busy).toBe(true)
    await second.answer()
    expect(now()).toMatchObject({ busy: false, open: false, error: null })
  })
})
