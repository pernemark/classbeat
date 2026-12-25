import { useCallback, useEffect, useState } from 'react'
import { adminError } from '../../api/admin'
import type { Person } from '../../api/adminCodes'
import { isReason, useMfaRequired } from './StepUp'

// What the two lists of the Codes screen share.

export const CELL = 'border-b border-line py-2 pr-4'

export function person(value: Person | null, none: string): string {
  if (value === null) return none
  return value.email ?? 'a deleted account'
}

export function stateTone(state: string): 'ok' | 'neutral' | 'bad' {
  if (state === 'active') return 'ok'
  if (state === 'disabled') return 'bad'
  return 'neutral'
}

export function useList<T>(load: (offset: number, signal?: AbortSignal) => Promise<{ items: T[]; nextOffset: number | null }>) {
  const onMfaRequired = useMfaRequired()
  // With the offset the server answered for: while another page loads, they are still of the old one.
  const [page, setPage] = useState<{ items: T[] | null; offset: number }>({ items: null, offset: 0 })
  const [nextOffset, setNextOffset] = useState<number | null>(null)
  const [offset, setOffset] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [round, setRound] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    load(offset, controller.signal).then(
      (found) => {
        setError(null)
        setPage({ items: found.items, offset })
        setNextOffset(found.nextOffset)
      },
      (caught: unknown) => {
        if (controller.signal.aborted) return
        if (isReason(caught, 403, 'mfa_required')) onMfaRequired()
        else setError(adminError(caught))
      },
    )
    return () => {
      controller.abort()
    }
  }, [load, offset, round, onMfaRequired])

  const reload = useCallback(() => {
    setRound((n) => n + 1)
  }, [])
  return { items: page.items, shown: page.offset, nextOffset, offset, setOffset, error, reload }
}

/** The ids a new row is told apart from: the newest page as the server answered it, and those made here. */
export function newestIds(list: { items: { id: string }[] | null; shown: number }, made: ReadonlySet<string>): ReadonlySet<string> | null {
  return list.shown === 0 && list.items !== null ? new Set([...list.items.map((item) => item.id), ...made]) : null
}

/** The row, on the page it was on or a later one: newer rows push it down, never up. */
export async function findRow<T extends { id: string }>(
  load: (offset: number) => Promise<{ items: T[]; nextOffset: number | null }>,
  from: number,
  id: string,
): Promise<T> {
  let offset: number | null = from
  while (offset !== null) {
    const page: { items: T[]; nextOffset: number | null } = await load(offset)
    const row = page.items.find((item) => item.id === id)
    if (row !== undefined) return row
    offset = page.nextOffset
  }
  throw new Error('row not found')
}
