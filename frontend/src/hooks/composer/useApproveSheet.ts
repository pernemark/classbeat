import { useEffect, useState } from 'react'
import { sheetState, type Approval } from '../../lib/composer/approval_model'
import type { ClassStep } from '../../lib/composer/classStep_policy'

/** Longer than a double click: the second press of one on the bar must not land on the sheet's button. */
export const ARM_MS = 500

/**
 * The approval sheet (ADR 0043 section 3). It is opened for exactly one approval, the one the page
 * holds at that moment, and `press` sends that one or nothing: when the list, the class or the step
 * is no longer the same, `state` says so and nothing is sent.
 */
export function useApproveSheet(
  now: Approval | null,
  step: ClassStep,
  approve: { send: (approval: Approval) => Promise<boolean>; clear: () => void },
) {
  const [opened, setOpened] = useState<Approval | null>(null)
  const [armed, setArmed] = useState(false)
  const state = sheetState(opened, now, step)
  useEffect(() => {
    if (opened === null) return
    const timer = setTimeout(() => {
      setArmed(true)
    }, ARM_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [opened])
  const close = () => {
    setOpened(null)
    setArmed(false)
  }
  return {
    state,
    armed,
    open: () => {
      if (step.kind !== 'approve' || step.wait !== null || now === null) return
      approve.clear()
      setArmed(false)
      setOpened(now)
    },
    close,
    press: () => {
      if (opened === null || !armed || state !== 'open') return
      void approve.send(opened).then((sent) => {
        // A late answer closes only the sheet it was given in, never one opened for a newer list.
        if (sent) setOpened((shown) => (shown === opened ? null : shown))
      })
    },
  }
}

export type ApproveSheetFlow = ReturnType<typeof useApproveSheet>
