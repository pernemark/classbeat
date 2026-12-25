import { describe, expect, it } from 'vitest'
import { SupersededError } from './deadline'
import { sessionWrite } from './sessionWrites'

/** One open write: its signal, and what became of it. */
function start(kind: 'in' | 'out' | 'rotate') {
  let signal!: AbortSignal
  let end!: () => void
  const outcome = sessionWrite(kind, (given) => {
    signal = given
    return new Promise<string>((resolve, reject) => {
      end = () => {
        resolve('ok')
      }
      given.addEventListener('abort', () => {
        reject(new DOMException('aborted', 'AbortError'))
      })
    })
  }).catch((error: unknown) => error)
  return { signal, end, outcome }
}

describe('a newer sign-in or sign-out takes the place of an open one', () => {
  it.each([
    ['in', 'in', true],
    ['out', 'in', true],
    ['in', 'out', true],
    ['out', 'out', false],
    ['rotate', 'in', true],
    ['rotate', 'out', true],
    ['rotate', 'rotate', false],
    ['in', 'rotate', false],
    ['out', 'rotate', false],
  ] as const)('an open %s when a new %s is sent: dropped is %s', async (first, second, dropped) => {
    const old = start(first)
    const next = start(second)
    expect(old.signal.aborted).toBe(dropped)
    expect(next.signal.aborted).toBe(false)
    old.end()
    next.end()
    if (dropped) expect(await old.outcome).toBeInstanceOf(SupersededError)
    else expect(await old.outcome).toBe('ok')
    expect(await next.outcome).toBe('ok')
  })

  it('one that was answered is left alone', async () => {
    const old = start('in')
    old.end()
    await old.outcome
    start('in').end()
    expect(old.signal.aborted).toBe(false)
  })
})
