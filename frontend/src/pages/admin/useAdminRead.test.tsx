import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useList } from './codesList'
import { useAdminRead } from './useAdminRead'

// #1688: the `group` rule of the admin reads.

vi.mock('./StepUp', () => ({ useMfaRequired: () => () => undefined, isReason: () => false }))

/** Runs `what` and whatever it lets happen at once. */
const settled = (what: () => void) =>
  act(() => {
    what()
    return Promise.resolve()
  })

/** Reads that answer only when told to, one per key asked for. */
function reads() {
  const sent: { key: string; resolve: (value: string) => void; reject: (error: unknown) => void }[] = []
  const read = (key: string) => () =>
    new Promise<string>((resolve, reject) => {
      sent.push({ key, resolve, reject })
    })
  const last = () => sent[sent.length - 1]!
  return {
    read,
    answer: (value: string) => settled(() => last().resolve(value)),
    fail: () => settled(() => last().reject(new Error('down'))),
  }
}

function page(server: ReturnType<typeof reads>) {
  return renderHook(({ key, group }) => useAdminRead(server.read(key), key, group), {
    initialProps: { key: 'pending 0', group: 'pending' },
  })
}

describe('useAdminRead with a group', () => {
  it('keeps the rows while another page of the group loads, and says they are of another page', async () => {
    const server = reads()
    const { result, rerender } = page(server)
    await server.answer('first')
    expect(result.current).toMatchObject({ data: 'first', other: false })
    rerender({ key: 'pending 50', group: 'pending' })
    expect(result.current).toMatchObject({ data: 'first', other: true })
    await server.answer('second')
    expect(result.current).toMatchObject({ data: 'second', other: false })
  })

  it('drops the rows when the next page brings nothing', async () => {
    const server = reads()
    const { result, rerender } = page(server)
    await server.answer('first')
    rerender({ key: 'pending 50', group: 'pending' })
    await server.fail()
    expect(result.current.data).toBeUndefined()
    expect(result.current.failure).not.toBeNull()
  })

  it('shows no rows of another group', async () => {
    const server = reads()
    const { result, rerender } = page(server)
    await server.answer('first')
    rerender({ key: 'issued 0', group: 'issued' })
    expect(result.current).toMatchObject({ data: undefined, other: false })
  })

  it('keeps a list of codes on screen while its next page loads', async () => {
    const sent: ((value: { items: string[]; nextOffset: number | null }) => void)[] = []
    const load = () => new Promise<{ items: string[]; nextOffset: number | null }>((resolve) => sent.push(resolve))
    const { result } = renderHook(() => useList(load))
    await settled(() => sent[0]!({ items: ['a'], nextOffset: 50 }))
    act(() => result.current.setOffset(50))
    expect(result.current).toMatchObject({ items: ['a'], shown: 0, offset: 50 })
  })
})
