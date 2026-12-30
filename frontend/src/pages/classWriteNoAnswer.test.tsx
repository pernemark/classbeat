import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { CLASS_PATH, MOWL_CONNECTION, REV1, REV2, classBody, classRoutes, revisionBody, summaryBody } from '../test/classFixtures'
import { json, reason, type Handler } from '../test/fakeApi'
import { CLASS_ID, jobBody, openStream } from '../test/jobFixtures'
import { firstThen, later, lost, never, open, pass, press, settle } from '../test/openApp'

// The class page's writes to another account: Save, Update and "Replace anyway" to MOWL, and Send to player
// (#1652). Without an answer the page never makes a second one: the same key goes with every further press,
// whatever version or kind it is for, and a job that did start shows itself.

const PAGE = `/en/classes/${CLASS_ID}`
const SAVED_ID = 'd1111111-1111-4111-8111-111111111111'
const JOB = 'e1111111-1111-4111-8111-111111111111'
const JOB_PATH = `/api/jobs/${JOB}`

type Routes = Record<string, Handler | object>

const MOWL = {
  connections: [
    { id: MOWL_CONNECTION, provider: 'mowl', status: 'connected', last_error: null, connected_at: '2026-10-01T10:00:00Z', last_used_at: null },
  ],
}
const SAVED = {
  count: 1, latest_revision_number: 1, latest_saved_at: '2026-10-29T11:00:00Z', latest_up_to_date: false, latest_saved_workout_id: SAVED_ID, detached_count: 0,
}
const PLAYER = { status: 'connected', last_error: null, connected_at: '2026-11-10T10:00:00Z', link_enabled: true }

interface Case {
  name: string
  kind: string
  cls: Record<string, unknown>
  /** Opens the confirmation. */
  ask: () => Promise<void>
  group: string
  button: string
}
const CASES: Case[] = [
  { name: 'Save to MOWL', kind: 'save_workout', cls: {}, ask: () => press('Save to MOWL'), group: 'Confirm', button: 'Save to MOWL' },
  { name: 'Update saved', kind: 'update_workout', cls: { saved: SAVED }, ask: () => press('Update workout'), group: 'Confirm', button: 'Update workout' },
  { name: 'Send to player', kind: 'send_to_player', cls: {}, ask: () => press('Send to player'), group: 'Send to classbeat-player', button: 'Send to player' },
]

/** The page of a class whose open job is what `running` says. */
const page = (one: Case, post: Handler | object, running: () => boolean = () => false, more: Routes = {}) =>
  open(PAGE, {
    ...classRoutes({ revisionBodies: { [REV2]: revisionBody(REV2, 2) } }),
    [`GET ${CLASS_PATH}`]: () => classBody({ ...one.cls, open_job: running() ? { id: JOB, kind: one.kind, state: 'running' } : null }),
    'GET /api/connections': MOWL,
    'GET /api/connections/player': PLAYER,
    'POST /api/jobs': post,
    [`GET ${JOB_PATH}`]: jobBody('running', { id: JOB, kind: one.kind }),
    [`GET ${JOB_PATH}/events`]: openStream,
    ...more,
  })
const confirm = async (one: Case) => {
  fireEvent.click(within(screen.getByRole('group', { name: one.group })).getByRole('button', { name: one.button }))
  await settle()
}
const keys = (api: Awaited<ReturnType<typeof page>>) => api.to('POST', '/api/jobs').map((call) => call.headers.get('Idempotency-Key'))
const made = (one: Case) => () => json(jobBody('queued', { id: JOB, kind: one.kind }), 201)

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
})

describe.each(CASES)('$name with no answer', (one) => {
  it('says so, looks at the class, and shows the run when it did start, with nothing left to press', async () => {
    let started = false
    const api = await page(one, () => {
      started = true
      return new Promise(() => undefined)
    }, () => started)
    await one.ask()
    await confirm(one)
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(screen.queryByTestId('unknown-outcome')).toBeNull() // the run says it
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
    const group = screen.queryByRole('group', { name: one.group })
    if (group !== null) expect(within(group).queryByRole('button', { name: one.button })).toBeNull()
    expect(api.to('POST', '/api/jobs')).toHaveLength(1)
  })

  it('sends a second press with the same key and the same body, so it is one job', async () => {
    const api = await page(one, firstThen(lost, made(one)))
    await one.ask()
    await confirm(one)
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent(`Press ${one.button} again`)
    await confirm(one)
    const [first, second] = keys(api)
    expect(first).toBeTruthy()
    expect(second).toBe(first)
    const [a, b] = api.to('POST', '/api/jobs')
    expect(b?.body).toEqual(a?.body)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  })

  it('uses a late answer, and keeps the key no longer', async () => {
    const answer = later()
    const api = await page(one, answer.handler)
    await one.ask()
    await confirm(one)
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByTestId('unknown-outcome')).toBeInTheDocument()
    await answer.give(made(one)())
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(keys(api)[0])
  })

  it('a late answer of the first press changes nothing once a second one was made', async () => {
    const answer = later()
    const api = await page(one, answer.handler)
    await one.ask()
    await confirm(one)
    await pass(ANSWER_TIMEOUT_MS)
    await confirm(one)
    expect(keys(api)[1]).toBe(keys(api)[0])
    await answer.give(reason(409, 'class_busy'), 0) // the replaced one
    expect(screen.getByTestId('class-header')).not.toHaveTextContent(/Something is already running/)
    await answer.give(made(one)(), 1)
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
  })

  it('says that an earlier press did start when the next one is for something else, and starts nothing', async () => {
    const api = await page(one, firstThen(lost, () => reason(409, 'idempotency_mismatch')))
    await one.ask()
    await confirm(one)
    await confirm(one)
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('An earlier try did start after all')
    expect(api.to('POST', '/api/jobs')).toHaveLength(2)
  })

  it('a refusal is not an unknown: the page may be asked again under the same key', async () => {
    await page(one, () => reason(429, 'busy'))
    await one.ask()
    await confirm(one)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0)
  })

  it('sends nothing when the page was left while the version was still being read', async () => {
    const version = later()
    let slow = false
    const api = await page(one, made(one), () => false, {
      [`GET ${CLASS_PATH}/revisions/${REV1}`]: () => (slow ? version.handler(undefined, new Headers()) : revisionBody(REV1, 1)),
    })
    await one.ask()
    slow = true
    await confirm(one)
    fireEvent.click(within(screen.getByRole('main')).getAllByRole('link', { name: 'My classes' })[0]!)
    await settle()
    expect(screen.queryByTestId('class-header')).toBeNull()
    await version.give(revisionBody(REV1, 1))
    expect(api.to('POST', '/api/jobs')).toHaveLength(0)
  })
})

const ended = (state: string) =>
  `An earlier try did start after all, ${state === 'completed' ? 'and it finished' : 'but it stopped'}. This time nothing was started.`
const CLAIMS = /Saved to MOWL as|Updated|Sent to classbeat-player|was not saved|failed/i
/** The server's answer to a key it has already: the job of the first press, as it is now. */
const earlier = (one: Case, state: string) => () => json(jobBody(state, { id: JOB, kind: one.kind }), 200)

describe.each(CASES)('$name after its page was left before the answer', (one) => {
  /** Presses once and leaves; the server made the job. */
  const pressAndLeave = async () => {
    const api = await page(one, never)
    await one.ask()
    await confirm(one)
    const [call] = api.to('POST', '/api/jobs')
    cleanup()
    return { key: keys(api)[0], body: call?.body }
  }

  it.each(['completed', 'failed', 'cancelled', 'expired'])('back when that job is %s: says so, claims nothing, and only the next press is a new one', async (state) => {
    const first = await pressAndLeave()
    const api = await page(one, firstThen(earlier(one, state), made(one)))
    await one.ask()
    await confirm(one)
    expect(keys(api)).toEqual([first.key])
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent(ended(state))
    expect(screen.getByTestId('unknown-outcome')).not.toHaveTextContent(CLAIMS)
    expect(screen.queryByText(/as a private workout/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()

    await confirm(one)
    expect(keys(api)).toHaveLength(2)
    expect(keys(api)[1]).not.toBe(first.key)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
  })

  it('back while that job still runs: follows it, and starts no other', async () => {
    const first = await pressAndLeave()
    const api = await page(one, earlier(one, 'running'))
    await one.ask()
    await confirm(one)
    expect(keys(api)).toEqual([first.key])
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
  })

  it('back after connecting another account, which the request does not show: says so as well', async () => {
    const first = await pressAndLeave()
    const other = { connections: [{ ...MOWL.connections[0], account: 'other@example.test', connected_at: '2026-12-01T10:00:00Z' }] }
    const api = await page(one, firstThen(earlier(one, 'completed'), made(one)), () => false, {
      'GET /api/connections': other,
      'GET /api/connections/player': { ...PLAYER, connected_at: '2026-12-01T10:00:00Z' },
    })
    await one.ask()
    await confirm(one)
    expect(api.to('POST', '/api/jobs')[0]?.body).toEqual(first.body)
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent(ended('completed'))
    await confirm(one)
    expect(keys(api)[1]).not.toBe(first.key)
  })
})

describe.each(CASES)('$name with no answer, whose job this page has followed to its end', (one) => {
  it('is not taken for the next press: that one says so, and only the one after it starts another', async () => {
    let state = 'running'
    let started = false
    const api = await page(one, firstThen(() => {
      started = true
      return lost(undefined, new Headers())
    }, () => earlier(one, state)(), made(one)), () => started && state === 'running', { [`GET ${JOB_PATH}`]: () => jobBody(state, { id: JOB, kind: one.kind }) })
    await one.ask()
    await confirm(one)
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
    state = 'completed'
    await pass(60_000)
    await settle()
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
    expect(screen.queryByRole('group', { name: one.group })).toBeNull()
    if (one.kind === 'send_to_player') fireEvent.click(screen.getAllByRole('button', { name: 'Send again' })[0]!)
    else await one.ask()
    await confirm(one)
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent(ended('completed'))
    await confirm(one)
    const [first, second, third] = keys(api)
    expect(second).toBe(first)
    expect(third).not.toBe(first)
  })
})

describe('Replace anyway after its page was left before the answer', () => {
  const update = CASES[1]!
  const REPLACED = 'e2222222-2222-4222-8222-222222222222'
  const CHANGED = jobBody('failed', { id: JOB, kind: 'update_workout', error_category: 'program_changed' })
  const REPLACE_ROUTES = { [`GET ${JOB_PATH}`]: CHANGED, [`GET /api/jobs/${REPLACED}`]: jobBody('running', { id: REPLACED, kind: 'update_workout' }), [`GET /api/jobs/${REPLACED}/events`]: openStream }
  const answer = (state: string, status: number) => () => json(jobBody(state, { id: REPLACED, kind: 'update_workout' }), status)
  const inputs = (api: Awaited<ReturnType<typeof page>>) => api.to('POST', '/api/jobs').map((call) => (call.body as { input: { overwrite: boolean } }).input.overwrite)
  const replace = () => confirm({ ...update, button: 'Yes, replace it' })

  /** The page as an update of it ends because the workout was changed in MOWL, and its Replace pressed. */
  const visit = async (post: Handler) => {
    let first = true
    const api = await page(update, post, () => first, REPLACE_ROUTES)
    first = false
    await settle()
    await press('Update anyway')
    expect(api.to('POST', '/api/jobs')).toHaveLength(0)
    await replace()
    return api
  }

  it.each(['completed', 'failed', 'cancelled', 'expired'])('back when that job is %s, and pressed again: replaces nothing, says so, and only the next press does', async (state) => {
    const before = await visit(never)
    cleanup()
    const api = await visit(firstThen(answer(state, 200), answer('queued', 201)))
    expect(inputs(api)).toEqual([true])
    expect(keys(api)).toEqual(keys(before))
    expect(api.to('POST', '/api/jobs')[0]?.body).toEqual(before.to('POST', '/api/jobs')[0]?.body)
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent(ended(state))
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('To start a new one, press Yes, replace it.')
    expect(screen.getByTestId('unknown-outcome')).not.toHaveTextContent(CLAIMS)
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()

    await replace()
    expect(inputs(api)).toEqual([true, true])
    expect(keys(api)[1]).not.toBe(keys(api)[0])
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
  })

  it('back while that job still runs, and pressed again: follows it, and replaces nothing more', async () => {
    const before = await visit(never)
    cleanup()
    const api = await visit(answer('running', 200))
    expect(keys(api)).toEqual(keys(before))
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
  })

  it('back, and Update pressed instead: is told of the replacement, and the next press is a plain update', async () => {
    const before = await visit(never)
    cleanup()
    // The server knows the key with another body: an update that replaces nothing by itself.
    const api = await page(update, firstThen(() => reason(409, 'idempotency_mismatch'), answer('queued', 201)), () => false, REPLACE_ROUTES)
    await update.ask()
    await confirm(update)
    expect(keys(api)).toEqual(keys(before))
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('An earlier try did start after all, with what you had chosen then.')
    await confirm(update)
    expect(inputs(api)).toEqual([false, false])
    expect(keys(api)[1]).not.toBe(keys(api)[0])
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
  })
})

describe('an update pressed before the class got a newer version', () => {
  it('names the version of its own press, and the newer one is refused rather than written twice', async () => {
    const update = CASES[1]!
    let current = REV1
    const api = await page(update, firstThen(lost, () => reason(409, 'idempotency_mismatch')), () => false, {
      [`GET ${CLASS_PATH}`]: () => classBody({ saved: SAVED, current_revision_id: current, current_revision_number: current === REV1 ? 1 : 2 }),
      [`GET ${CLASS_PATH}/revisions`]: () => ({ revisions: [summaryBody(REV1, 1, { is_current: current === REV1 }), summaryBody(REV2, 2, { is_current: current === REV2 })] }),
    })
    await update.ask()
    current = REV2 // another tab made version 2: the reload after the lost answer shows it
    await confirm(update)
    await confirm(update)
    const bodies = api.to('POST', '/api/jobs').map((call) => (call.body as { input: { revision_id: string } }).input.revision_id)
    expect(bodies).toEqual([REV1, REV2])
    expect(keys(api)[1]).toBe(keys(api)[0])
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('An earlier try did start after all')
  })
})

describe('Stop with no answer', () => {
  const save = CASES[0]!
  const running = (cancel: Handler | object, job: Handler | object) =>
    page(save, never, () => true, { [`POST ${JOB_PATH}/cancel`]: cancel, [`GET ${JOB_PATH}`]: job, [`GET ${JOB_PATH}/events`]: openStream })

  it('shows it as stopping when the job says that the stop went through', async () => {
    let asked = false
    await running(
      () => {
        asked = true
        return new Promise(() => undefined)
      },
      () => jobBody('running', { id: JOB, kind: 'save_workout', cancel_requested: asked }),
    )
    await press('Stop')
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled()
  })

  it('can be pressed again once no answer can come, when the job goes on', async () => {
    const api = await running(firstThen(lost, () => jobBody('running', { id: JOB, kind: 'save_workout', cancel_requested: true })), jobBody('running', { id: JOB, kind: 'save_workout' }))
    await press('Stop')
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('the work is still going on')
    await press('Stop')
    expect(api.to('POST', `${JOB_PATH}/cancel`)).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled()
  })

  it('says nothing of its own when the job had ended', async () => {
    await running(() => reason(409, 'not_cancellable'), jobBody('running', { id: JOB, kind: 'save_workout' }))
    await press('Stop')
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(within(screen.getByTestId('class-header')).queryByRole('alert')).toBeNull()
  })
})

describe('typing on while an answer is awaited', () => {
  it('a notice in the header does not move the page of someone in the message box', async () => {
    const scroll = vi.fn()
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: scroll, configurable: true, writable: true })
    try {
      await page(CASES[0]!, never)
      await press('Save to MOWL')
      await confirm(CASES[0]!)
      const box = screen.getByLabelText('What should change?')
      box.focus()
      scroll.mockClear()
      await pass(ANSWER_TIMEOUT_MS)
      await settle()
      expect(screen.getByTestId('unknown-outcome')).toBeInTheDocument()
      expect(box).toHaveFocus()
      expect(scroll).not.toHaveBeenCalled()
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    }
  })
})
