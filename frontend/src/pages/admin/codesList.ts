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
  const [items, setItems] = useState<T[] | null>(null)
  const [nextOffset, setNextOffset] = useState<number | null>(null)
  const [offset, setOffset] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [round, setRound] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    load(offset, controller.signal).then(
      (found) => {
        setError(null)
        setItems(found.items)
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
  return { items, nextOffset, offset, setOffset, error, reload }
}

/** The ids on screen, when they are the newest ones: what a new row is told apart from. */
export function newestIds(list: { items: { id: string }[] | null; offset: number }): ReadonlySet<string> | null {
  return list.offset === 0 && list.items !== null ? new Set(list.items.map((item) => item.id)) : null
}

/** The row on the page shown; one that is not there any more says nothing about it, so that is a failed read. */
export function rowOf<T extends { id: string }>(items: readonly T[], id: string): T {
  const row = items.find((item) => item.id === id)
  if (row === undefined) throw new Error('row not on this page')
  return row
}
