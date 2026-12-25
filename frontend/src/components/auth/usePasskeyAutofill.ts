import { useEffect, useRef } from 'react'
import { ApiError } from '../../api/client'
import { NoAnswerError } from '../../api/deadline'
import { pickPasskey, type PickedPasskey } from '../../auth/passkeyCeremony'
import { conditionalAvailable, PasskeyCancelled } from '../../auth/webauthn'
import type { Sent } from '../../hooks/useWrite'

/** Wait before restarting a failed autofill ceremony; it doubles with each failure in a row. */
export const AUTOFILL_RETRY_MS = 1000
/** Failures in a row after which autofill stops for good (the button still works). */
export const AUTOFILL_MAX_FAILURES = 5

interface Options {
  /** True while the button's own ceremony runs: autofill stops, and starts again after it. */
  paused: boolean
  /** Sends the passkey the user chose; rejects when the server refuses it. */
  onPicked: (picked: PickedPasskey) => Promise<Sent>
  /** A failure the user should read; autofill otherwise fails quietly. */
  onError: (error: unknown) => void
}

/** Resolves once the page is visible, or at once when `signal` aborts (its listener goes too). */
function visible(signal: AbortSignal): Promise<void> {
  if (signal.aborted || document.visibilityState === 'visible') return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      document.removeEventListener('visibilitychange', check)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const check = () => {
      if (document.visibilityState === 'visible') done()
    }
    document.addEventListener('visibilitychange', check)
    signal.addEventListener('abort', done)
  })
}

/**
 * Not worth a message: a challenge that ran out (the browser's timeout, or the server's
 * `passkey_failed`), and a start with no answer, which the user did not ask for.
 */
function quiet(error: unknown): boolean {
  return (
    error instanceof PasskeyCancelled ||
    error instanceof NoAnswerError ||
    (error instanceof ApiError && error.reason === 'passkey_failed')
  )
}

/** 429 and 503 (ADR 0019 section 6) and 404 `feature_off` say "stop asking". */
function stops(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 429 || error.status === 503 || error.status === 404)
}

/**
 * Passkey autofill on the email field (conditional mediation, ADR 0019 section 5). The ceremony
 * restarts when its challenge expires, but only while the page is visible, so a forgotten tab
 * does not start one every five minutes. It stops on a rate limit or a busy server, and after a
 * few failures in a row, or once a choice was sent whose outcome is unknown: the page then says so.
 */
export function usePasskeyAutofill({ paused, onPicked, onError }: Options): void {
  const picked = useRef(onPicked)
  const failed = useRef(onError)
  useEffect(() => {
    picked.current = onPicked
    failed.current = onError
  })

  useEffect(() => {
    if (paused) return
    const controller = new AbortController()
    const { signal } = controller
    const pause = (ms: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms)
        signal.addEventListener('abort', () => {
          clearTimeout(timer)
          resolve()
        })
      })

    async function loop(): Promise<void> {
      if (!(await conditionalAvailable()) || signal.aborted) return
      let failures = 0
      while (!signal.aborted) {
        await visible(signal)
        if (signal.aborted) return
        try {
          const sent = await picked.current(await pickPasskey({ conditional: true, signal }))
          if (sent !== 'shut') return
          await pause(AUTOFILL_RETRY_MS) // another sign-in was open, so the choice was not used: offer it again
        } catch (error) {
          if (signal.aborted) return
          if (!quiet(error)) failed.current(error)
          if (stops(error)) return
          failures += 1
          if (failures >= AUTOFILL_MAX_FAILURES) return
          await pause(AUTOFILL_RETRY_MS * 2 ** (failures - 1))
        }
      }
    }
    void loop()
    return () => {
      controller.abort()
    }
  }, [paused])
}
