import { useEffect, useState } from 'react'
import { adminError } from '../../api/admin'
import { listInviteRequests, type InviteRequest, type RequestState } from '../../api/adminInviteRequests'
import { getSettings, type Plan } from '../../api/adminSettings'
import { isReason, useMfaRequired } from './StepUp'
import type { Shown } from './ReadState'
import { useAdminRead } from './useAdminRead'

// The reads of the Invite requests screen (ADR 0033, #989): one page of requests at a time with
// the server's count of the whole pending queue, and the Settings facts the screen needs (the
// plans, for their names and the tier choice, and whether mail can go out), read once.

export const PAGE = 50

export interface Requests {
  read: Shown
  items: InviteRequest[] | null
  next: number | null
  /** The whole pending queue (the server's count); null until the first page has loaded. */
  pending: number | null
  reload: () => void
}

export function useRequests(state: RequestState, offset: number): Requests {
  const read = useAdminRead(
    (signal) => listInviteRequests(state, offset, PAGE, signal),
    `${state}\n${String(offset)}`,
    state,
  )
  return {
    read,
    items: read.data?.requests ?? null,
    next: read.data?.nextOffset ?? null,
    pending: read.data?.pending ?? null,
    reload: read.reload,
  }
}

export interface Facts {
  /** Lowest rank first; null while loading or after an error. */
  plans: Plan[] | null
  /** null while loading or after an error: neither "on" nor "not set up". */
  mailConfigured: boolean | null
  error: string | null
  /** Reads them again after an error. */
  retry: () => void
}

export function useSettingsFacts(): Facts {
  const onMfaRequired = useMfaRequired()
  const [facts, setFacts] = useState<Omit<Facts, 'retry'>>({ plans: null, mailConfigured: null, error: null })
  const [tries, setTries] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    getSettings(controller.signal).then(
      (view) => {
        const plans = [...view.plans].sort((a, b) => a.rank - b.rank)
        setFacts({ plans, mailConfigured: view.readOnly.mailConfigured, error: null })
      },
      (caught: unknown) => {
        if (controller.signal.aborted) return
        if (isReason(caught, 403, 'mfa_required')) onMfaRequired()
        else setFacts({ plans: null, mailConfigured: null, error: adminError(caught) })
      },
    )
    return () => {
      controller.abort()
    }
  }, [onMfaRequired, tries])
  return {
    ...facts,
    retry: () => {
      setFacts((was) => ({ ...was, error: null }))
      setTries((n) => n + 1)
    },
  }
}
