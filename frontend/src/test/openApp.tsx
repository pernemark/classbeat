import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { vi } from 'vitest'
import { App } from '../App'
import { SessionProvider } from '../auth/SessionContext'
import { I18nProvider } from '../i18n/I18n'
import { RouterProvider } from '../router/Router'
import { SIGNED_IN, fakeApi, type Handler } from './fakeApi'

// The whole app, or one part of it, on fake timers and a fake API, for tests of slow and failed reads (#1649).

/** A request the server never answers. */
export const never: Handler = () => new Promise(() => undefined)

/** A connection that breaks after the request was sent. */
export const lost: Handler = () => Promise.reject(new TypeError('Failed to fetch'))

/** Answers the test gives when it wants to, one per request and in any order. */
export function later() {
  const open: ((answer: unknown) => void)[] = []
  const handler: Handler = () => new Promise((resolve) => open.push(resolve))
  const give = async (answer: unknown, nth = 0) => {
    open[nth]?.(answer)
    await settle()
  }
  return { handler, give }
}

/** The first answer, then the second for every later call. (Not called `then`: a module that exports one never finishes loading.) */
export function firstThen(...answers: [first: Handler | object, ...later: (Handler | object)[]]): Handler {
  let calls = 0
  return (body, headers) => {
    const answer = answers[Math.min(calls++, answers.length - 1)]!
    return typeof answer === 'function' ? (answer as Handler)(body, headers) : answer
  }
}

export async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** The hashes being made: the engine makes one on a thread of its own, which no fake timer waits for. */
const hashes = new Set<Promise<unknown>>()
const digest = crypto.subtle.digest.bind(crypto.subtle)
crypto.subtle.digest = (...args) => {
  const made = digest(...args)
  const over = () => hashes.delete(made)
  hashes.add(made)
  made.then(over, over)
  return made
}

export async function settle() {
  for (let i = 0; i < 2 || hashes.size > 0; i++) {
    await act(async () => {
      await vi.dynamicImportSettled()
      await Promise.allSettled(hashes)
    })
    await pass(10)
  }
}

export async function open(url: string, routes: Record<string, Handler | object>) {
  const api = fakeApi({ 'GET /api/auth/session': SIGNED_IN, ...routes })
  window.history.replaceState(null, '', url)
  render(<App />)
  await settle()
  return api
}

/** One component in the providers it needs. */
export async function mount(node: ReactNode, routes: Record<string, Handler | object>) {
  const api = fakeApi({ 'GET /api/auth/session': SIGNED_IN, ...routes })
  render(
    <SessionProvider>
      <I18nProvider initial="en">
        <RouterProvider initialLocation={{ pathname: '/en', search: '' }}>{node}</RouterProvider>
      </I18nProvider>
    </SessionProvider>,
  )
  await settle()
  return api
}

export async function press(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
