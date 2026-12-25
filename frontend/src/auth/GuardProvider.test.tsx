import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode, useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError } from '../api/client'
import { Toaster, toast } from '../components/ui/toast'
import { RouterProvider } from '../router/Router'
import { SIGNED_IN, fakeApi } from '../test/fakeApi'
import { GuardProvider } from './GuardProvider'
import { PromptCancelled, useGuard, type Asked } from './prompts'
import { SessionProvider, useSession } from './SessionContext'

type Outcome = 'pending' | 'done' | 'cancelled' | 'failed'

const ROUTES = {
  'GET /api/auth/session': SIGNED_IN,
  'GET /api/auth/identities': { identities: [], has_password: true, available: [] },
}
const A: Asked = { text: 'mfa.setUp' }
const B: Asked = { text: 'export.button' }
const C: Asked = { text: 'mfa.remove' }
const NOT_DONE = /^Not done: /

afterEach(() => {
  toast.dismiss('guard-not-done')
})

function page(node: React.ReactNode) {
  return (
    <StrictMode>
      <SessionProvider>
        <RouterProvider initialLocation={{ pathname: '/en', search: '' }}>
          <GuardProvider>
            {node}
            <Toaster />
          </GuardProvider>
        </RouterProvider>
      </SessionProvider>
    </StrictMode>
  )
}

function refused(level: 'reauth' | 'stepup') {
  return new ApiError(403, `${level}_required`, null, undefined)
}

/** Three guarded actions at once: two need re-authentication, one a step-up. */
function setup(grants: { reauth: boolean; stepup: boolean }) {
  const outcomes: Record<string, Outcome> = {}
  const need = (level: 'reauth' | 'stepup') => () =>
    grants[level] ? Promise.resolve(level) : Promise.reject(refused(level))
  function Runner() {
    const guard = useGuard()
    const run = (name: string, asked: Asked, action: () => Promise<string>) => {
      outcomes[name] = 'pending'
      guard(asked, action).then(
        () => {
          outcomes[name] = 'done'
        },
        (error: unknown) => {
          outcomes[name] = error instanceof PromptCancelled ? 'cancelled' : 'failed'
        },
      )
    }
    return (
      <button
        type="button"
        onClick={() => {
          run('a', A, need('reauth'))
          run('b', B, need('reauth'))
          run('c', C, need('stepup'))
        }}
      >
        go
      </button>
    )
  }
  const view = render(page(<Runner />))
  return { outcomes, unmount: view.unmount }
}

describe('GuardProvider with several prompts', () => {
  it('asks once for two actions that need the same, and then for the one that needs more', async () => {
    const grants = { reauth: false, stepup: false }
    const api = fakeApi({
      ...ROUTES,
      'POST /api/auth/reauth': () => {
        grants.reauth = true
        return { status: 'ok' }
      },
      'POST /api/auth/mfa/stepup': () => {
        grants.stepup = true
        return { ok: true }
      },
    })
    const { outcomes } = setup(grants)
    fireEvent.click(screen.getByRole('button', { name: 'go' }))

    let dialog = await screen.findByRole('dialog')
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    fireEvent.change(await within(dialog).findByLabelText('Password'), { target: { value: 'pw' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Set up authenticator' }))

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toHaveTextContent('Enter a two-factor code')
    })
    expect(outcomes.a).toBe('done')
    expect(outcomes.b).toBe('done')
    expect(api.to('POST', '/api/auth/reauth')).toHaveLength(1)

    dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Authenticator or recovery code'), { target: { value: '123456' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove two-factor' }))
    await waitFor(() => {
      expect(outcomes.c).toBe('done')
    })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a cancel is for the action the prompt names: the next one is asked about by itself', async () => {
    fakeApi(ROUTES)
    const { outcomes } = setup({ reauth: false, stepup: false })
    fireEvent.click(screen.getByRole('button', { name: 'go' }))
    for (const [name, words] of [
      ['a', 'Set up authenticator'],
      ['b', 'Download my data'],
      ['c', 'Remove two-factor'],
    ] as const) {
      await waitFor(() => {
        expect(screen.getByRole('dialog')).toHaveTextContent(words)
      })
      expect(outcomes[name]).toBe('pending')
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      await waitFor(() => {
        expect(outcomes[name]).toBe('cancelled')
      })
    }
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByText(NOT_DONE)).toBeNull() // the user said so
  })

  it('unmounting rejects every waiting action', async () => {
    fakeApi(ROUTES)
    const { outcomes, unmount } = setup({ reauth: false, stepup: false })
    fireEvent.click(screen.getByRole('button', { name: 'go' }))
    await screen.findByRole('dialog')
    unmount()
    await waitFor(() => {
      expect(outcomes).toEqual({ a: 'cancelled', b: 'cancelled', c: 'cancelled' })
    })
  })
})

/** One action in a part that can be closed (it stays mounted) or taken away; `ask`: how often it is refused. */
function part({ ask = 1, answers = {}, asked = A } = {}) {
  const sent: string[] = []
  const settled: string[] = []
  let refresh!: () => Promise<unknown>
  function Inner({ shown }: { shown: boolean }) {
    const guard = useGuard(shown)
    return (
      <button
        type="button"
        onClick={() => {
          guard(asked, (listener) => {
            listener.still?.()
            sent.push('sent')
            return sent.length <= ask ? Promise.reject(refused('reauth')) : Promise.resolve()
          }).then(
            () => settled.push('done'),
            (error: unknown) => settled.push(error instanceof PromptCancelled ? 'cancelled' : 'failed'),
          )
        }}
      >
        go
      </button>
    )
  }
  function Part() {
    const [state, setState] = useState<'open' | 'closed' | 'gone'>('open')
    refresh = useSession().refresh
    return (
      <>
        {state === 'gone' ? null : <Inner shown={state === 'open'} />}
        <button type="button" onClick={() => { setState('open') }}>open</button>
        <button type="button" onClick={() => { setState('closed') }}>close</button>
        <button type="button" onClick={() => { setState('gone') }}>take away</button>
      </>
    )
  }
  const api = fakeApi({ ...ROUTES, 'POST /api/auth/reauth': { status: 'ok' }, ...answers })
  render(page(<Part />))
  return { api, sent, settled, refresh: () => refresh() }
}

const click = (name: string) => {
  fireEvent.click(screen.getByText(name, { selector: 'button' }))
}
const passwordField = () => screen.findByLabelText('Password')
async function confirm(name = 'Set up authenticator') {
  fireEvent.change(await passwordField(), { target: { value: 'pw' } })
  fireEvent.click(screen.getByRole('button', { name }))
}

describe('a confirmation belongs to what asked for it', () => {
  it.each(['close', 'take away'])('%s with the prompt open: it closes, nothing is sent, and the user is told', async (how) => {
    const { sent, settled } = part()
    click('go')
    await passwordField()
    click(how)
    await waitFor(() => {
      expect(settled).toEqual(['cancelled'])
    })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(sent).toHaveLength(1)
    expect(screen.getByText('Not done: Set up authenticator. The page or dialog closed first, and nothing was changed.')).toBeInTheDocument()
  })

  it.each(['the open prompt', 'the check'])('another page during %s ends it, also for a part that both pages show', async (wait) => {
    let answer!: (value: object) => void
    const { sent, settled } = part({ answers: { 'POST /api/auth/reauth': () => new Promise<object>((resolve) => { answer = resolve }) } })
    click('go')
    await passwordField()
    if (wait === 'the check') await confirm()
    act(() => {
      window.history.pushState(null, '', '/en/account/spotify')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await waitFor(() => {
      expect(settled).toEqual(['cancelled'])
    })
    expect(screen.queryByRole('dialog')).toBeNull()
    if (wait === 'the check') {
      await act(async () => {
        answer({ status: 'ok' })
        await Promise.resolve()
      })
    }
    expect(sent).toHaveLength(1)
    expect(screen.getByText(NOT_DONE)).toBeInTheDocument()
  })

  it('a part that was closed and opened again does not take over the old attempt', async () => {
    let answer!: (value: object) => void
    const { sent, settled } = part({ answers: { 'POST /api/auth/reauth': () => new Promise<object>((resolve) => { answer = resolve }) } })
    click('go')
    await confirm()
    click('close')
    click('open')
    click('go') // sent for the second time, and that one needs no confirmation
    await waitFor(() => {
      expect(settled).toEqual(['cancelled', 'done'])
    })
    await act(async () => {
      answer({ status: 'ok' })
      await Promise.resolve()
    })
    expect(sent).toHaveLength(2)
  })

  it('the late answer to an old prompt does not confirm the action of a new one', async () => {
    let answer!: (value: object) => void
    const { sent, settled } = part({
      ask: 9,
      answers: { 'POST /api/auth/reauth': () => new Promise<object>((resolve) => { answer = resolve }) },
    })
    click('go')
    await confirm()
    click('close')
    click('open')
    click('go')
    await passwordField()
    await act(async () => {
      answer({ status: 'ok' })
      await Promise.resolve()
    })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(sent).toHaveLength(2)
    expect(settled).toEqual(['cancelled'])
  })

  it('ends when somebody else is signed in by then, and tells that person nothing', async () => {
    let who = SIGNED_IN
    const { sent, settled, refresh } = part({ answers: { 'GET /api/auth/session': () => who } })
    await waitFor(() => {
      expect(screen.getByText('go')).toBeInTheDocument()
    })
    await act(() => refresh())
    click('go')
    await passwordField()
    who = { ...SIGNED_IN, user: { ...SIGNED_IN.user, id: 'u2' } }
    await act(() => refresh())
    expect(settled).toEqual(['cancelled'])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByText(NOT_DONE)).toBeNull()
    expect(sent).toHaveLength(1)
  })

  it('is not sent for somebody else that the check itself found', async () => {
    let who = SIGNED_IN
    const { sent, settled, refresh } = part({
      answers: {
        'GET /api/auth/session': () => who,
        'POST /api/auth/reauth': () => {
          who = { ...SIGNED_IN, user: { ...SIGNED_IN.user, id: 'u2' } }
          return { status: 'ok' }
        },
      },
    })
    await act(() => refresh())
    click('go')
    await confirm()
    await waitFor(() => {
      expect(settled).toEqual(['cancelled'])
    })
    expect(sent).toHaveLength(1)
  })

  it('asks three times at most', async () => {
    const { sent, settled } = part({ ask: 9 })
    click('go')
    for (let n = 1; n <= 3; n++) {
      await waitFor(() => {
        expect(sent).toHaveLength(n)
      })
      await confirm()
    }
    await waitFor(() => {
      expect(settled).toEqual(['failed'])
    })
    expect(sent).toHaveLength(4)
  })
})

describe('what the prompt says', () => {
  it('a name in the action is plain text, and its button says the action', async () => {
    const name = '<b>{action}</b>'
    part({ asked: { text: 'guard.do.passkeyRemove', params: { name } } })
    click('go')
    const dialog = await screen.findByRole('dialog', { name: 'Confirm it is you' })
    await passwordField()
    const words = `Remove the passkey ${name}`
    expect(dialog).toHaveAccessibleDescription(`You asked for this: ${words}. It needs a recent sign-in, so confirm that it is you.`)
    expect(dialog.querySelector('b')).toBeNull()
    expect(within(dialog).getByRole('button', { name: words })).toBeInTheDocument()
  })
})
