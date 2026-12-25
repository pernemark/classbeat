import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { CLASS_PATH, MOWL_CONNECTION, REV1, REV2, REVISE_JOB, classBody, classRoutes, revisionBody, summaryBody } from '../test/classFixtures'
import { json, reason, type Handler } from '../test/fakeApi'
import { DRAFT_MIX, PREVIEW_PATH, previewBody } from '../test/mixFixtures'
import { CLASS_ID, jobBody, openStream } from '../test/jobFixtures'
import { firstThen, later, lost, never, open, pass, press, settle } from '../test/openApp'

// The class page's other changes with no answer (#1652): delete, duplicate, "Use this version", Beat 1, a change
// by chat. The page reads the class where the answer would have said it, and says only what it read.

const PAGE = `/en/classes/${CLASS_ID}`
type Routes = Record<string, Handler | object>

const MOWL = {
  connections: [
    { id: MOWL_CONNECTION, provider: 'mowl', status: 'connected', last_error: null, connected_at: '2026-10-01T10:00:00Z', last_used_at: null },
  ],
}
const gone = () => json({ detail: 'Not Found' }, 404)
const page = (more: Routes, cls: Record<string, unknown> = {}) => open(PAGE, { ...classRoutes({ cls }), 'GET /api/connections': MOWL, ...more })
const unknown = () => screen.queryByTestId('unknown-outcome')
const ended = (state: string) =>
  `An earlier try did start after all, ${state === 'completed' ? 'and it finished' : 'but it stopped'}. This time nothing was started.`
const OVER = ['completed', 'failed', 'cancelled', 'expired']

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('Delete class', () => {
  const DELETE = `DELETE ${CLASS_PATH}`
  const DONE = { deleted: true, mowl_workouts_kept: 1, note: 'x' }
  /** Delete class is in the header's ··· menu. */
  const openCard = async () => {
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More actions' }), { button: 0, ctrlKey: false })
    await settle()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete class' }))
    await settle()
  }
  const start = async () => {
    await openCard()
    await press('Yes, delete')
  }

  it('is done when the class is no longer there, and says what stays in MOWL from what it knew', async () => {
    let there = true
    await page({
      [`GET ${CLASS_PATH}`]: () => (there ? classBody({ saved: { count: 2, latest_revision_number: 1, latest_saved_at: null, latest_up_to_date: true } }) : gone()),
      [DELETE]: () => {
        there = false
        return new Promise(() => undefined)
      },
    })
    await start()
    expect(screen.getByRole('button', { name: 'Yes, delete' })).toBeDisabled()
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(screen.queryByTestId('class-header')).toBeNull()
    expect(screen.getByRole('main')).toHaveTextContent('Class deleted')
    expect(screen.getByRole('main')).toHaveTextContent('The 2 workouts we saved to your MOWL account stay there')
  })

  it('says that it can still happen while an answer can come, and is not offered again before that', async () => {
    const api = await page({ [DELETE]: never })
    await start()
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(unknown()).toHaveTextContent('the class was still there, but it can still be deleted')
    expect(screen.getByRole('button', { name: 'Yes, delete' })).toBeDisabled()
    expect(api.to('DELETE', CLASS_PATH)).toHaveLength(1)
  })

  it('can be sent again once it is lost, and a class that is gone by then counts as deleted', async () => {
    await page({ [DELETE]: firstThen(lost, gone) })
    await start()
    expect(unknown()).toHaveTextContent('You can delete it again')
    await press('Yes, delete')
    expect(screen.queryByTestId('class-header')).toBeNull()
    expect(screen.getByRole('main')).toHaveTextContent('Class deleted')
  })

  it('a first delete of a class that is gone is a refusal, not a success', async () => {
    await page({ [DELETE]: gone })
    await start()
    expect(screen.getByRole('main')).not.toHaveTextContent('Class deleted')
  })

  it('says that nothing could be read, and looks again on request', async () => {
    let up = true
    await page({ [`GET ${CLASS_PATH}`]: () => (up ? classBody() : Promise.reject(new TypeError('Failed to fetch'))), [DELETE]: lost })
    await openCard()
    up = false
    await press('Yes, delete')
    expect(unknown()).toHaveTextContent('we cannot tell whether the change went through')
    up = true
    await press('Check again')
    expect(unknown()).toHaveTextContent('the class was still there')
  })

  it('uses a late answer, what stays in MOWL included', async () => {
    const answer = later()
    await page({ [DELETE]: answer.handler })
    await start()
    await pass(ANSWER_TIMEOUT_MS)
    await answer.give(DONE)
    expect(screen.queryByTestId('class-header')).toBeNull()
    expect(screen.getByRole('main')).toHaveTextContent('The 1 workout we saved to your MOWL account stays there')
  })
})

describe('Duplicate', () => {
  const COPY = 'c9999999-9999-4999-8999-999999999999'
  const DUP = `POST ${CLASS_PATH}/duplicate`
  const MADE = { class_id: COPY, revision_id: REV2 }
  const open1 = async () => {
    fireEvent.click(screen.getAllByRole('button', { name: /^Duplicate/ })[0]!)
    await settle()
  }
  const send = async () => {
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Duplicate' }))
    await settle()
  }
  const keys = (api: Awaited<ReturnType<typeof page>>) => api.to('POST', `${CLASS_PATH}/duplicate`).map((c) => c.headers.get('Idempotency-Key'))

  it('sends the same press again under its key, so it is one class and one credit', async () => {
    const api = await page({ [DUP]: firstThen(lost, () => json(MADE, 201)) })
    await open1()
    await send()
    expect(within(screen.getByRole('dialog')).getByTestId('unknown-outcome')).toHaveTextContent('nothing starts twice')
    await send()
    expect(keys(api)[0]).toBeTruthy()
    expect(keys(api)[1]).toBe(keys(api)[0])
    expect(window.location.pathname).toBe(`/en/classes/${COPY}`)
  })

  it('a copy that turns out to be made after the dialog was closed does not take the user away', async () => {
    const answer = later()
    await page({ [DUP]: answer.handler })
    await open1()
    await send()
    await pass(ANSWER_TIMEOUT_MS)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    await settle()
    await answer.give(json(MADE, 201))
    expect(window.location.pathname).toBe(PAGE)
  })

  it('after the page was left: says that a copy was made then, shows it, and only the next press makes another', async () => {
    const before = await page({ [DUP]: never })
    await open1()
    await send()
    cleanup()
    const api = await page({ [DUP]: firstThen(() => json(MADE, 200), () => json({ ...MADE, class_id: CLASS_ID.replace(/^2/, '9') }, 201)) })
    await open1()
    await send()
    expect(keys(api)).toEqual(keys(before))
    expect(window.location.pathname).toBe(PAGE)
    expect(unknown()).toHaveTextContent('An earlier try did make a copy after all. This time nothing was copied.')
    expect(within(unknown()!).getByRole('link', { name: 'Open the class' })).toHaveAttribute('href', `/en/classes/${COPY}`)
    await send()
    expect(keys(api)[1]).not.toBe(keys(api)[0])
    expect(window.location.pathname).toBe(`/en/classes/${CLASS_ID.replace(/^2/, '9')}`)
  })

  it('a copy that was there already, answered after the dialog was closed, is told at the next press', async () => {
    const answer = later()
    const api = await page({ [DUP]: firstThen(lost, answer.handler, () => json(MADE, 200)) })
    await open1()
    await send()
    await send()
    await pass(ANSWER_TIMEOUT_MS)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    await settle()
    await answer.give(json(MADE, 200))
    await open1()
    await send()
    expect(new Set(keys(api)).size).toBe(1)
    expect(unknown()).toHaveTextContent('An earlier try did make a copy after all.')
  })
})

describe('Use this version', () => {
  const PICK = `POST ${CLASS_PATH}/current`
  /** Version 2 is current; the page shows version 1. */
  const two = (current: () => string, pick: Handler | object, more: Routes = {}) =>
    page({
      [`GET ${CLASS_PATH}`]: () => classBody({ current_revision_id: current(), current_revision_number: current() === REV1 ? 1 : 2, revision_count: 2 }),
      [`GET ${CLASS_PATH}/revisions`]: () => ({ revisions: [summaryBody(REV1, 1, { is_current: current() === REV1 }), summaryBody(REV2, 2, { is_current: current() === REV2 })] }),
      [`GET ${CLASS_PATH}/revisions/${REV2}`]: revisionBody(REV2, 2),
      [PICK]: pick,
      ...more,
    })
  const use = async () => {
    fireEvent.click(screen.getAllByRole('button', { name: 'Use this version 1' })[0]!)
    await settle()
  }

  it('names the version that was current at the press', async () => {
    const api = await two(() => REV2, () => reason(409, 'stale_revision'))
    await use()
    expect(api.to('POST', `${CLASS_PATH}/current`)[0]?.body).toMatchObject({ revision_id: REV1, expected_current_id: REV2 })
  })

  it('sends nothing when the page was left before the version was read', async () => {
    const slow = later()
    let pressed = false
    const api = await two(() => REV2, { revision_id: REV1 }, {
      [`GET ${CLASS_PATH}`]: (body, headers) =>
        pressed ? slow.handler(body, headers) : classBody({ current_revision_id: REV2, current_revision_number: 2, revision_count: 2 }),
      'GET /api/classes': { classes: [], next_cursor: null },
    })
    pressed = true
    await use()
    fireEvent.click(within(screen.getByRole('main')).getAllByRole('link', { name: 'My classes' })[0]!)
    await settle()
    const reads = api.to('GET', `${CLASS_PATH}/revisions/${REV1}`).length
    await slow.give(classBody({ current_revision_id: REV2, current_revision_number: 2, revision_count: 2 }))
    expect(api.to('GET', `${CLASS_PATH}/revisions/${REV1}`).length).toBeGreaterThan(reads) // it did go on reading
    expect(api.to('POST', `${CLASS_PATH}/current`)).toHaveLength(0)
  })

  it('is done when the class shows it, and the late answer then changes nothing', async () => {
    let current = REV2
    const answer = later()
    await two(() => current, (body, headers) => {
      current = REV1
      return answer.handler(body, headers)
    })
    await use()
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(screen.queryByText(/The version may have changed anyway/)).toBeNull()
    expect(screen.queryAllByRole('button', { name: 'Use this version 1' })).toHaveLength(0)
    await answer.give(reason(409, 'stale_revision'))
    expect(screen.queryByText(/We got no answer/)).toBeNull()
  })

  it('says that it may have changed when the class does not show it, and can be pressed again', async () => {
    const api = await two(() => REV2, lost)
    await use()
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('The version may have changed anyway, or still can')
    expect(screen.getByTestId('unknown-outcome')).toHaveFocus()
    await use()
    expect(api.to('POST', `${CLASS_PATH}/current`)).toHaveLength(2)
  })
})

describe('Beat 1', () => {
  const song = (n: number, beats = 0) => ({ song: n, start: (n - 1) * 231, end: n * 231, bpm: 128, estimate: false, title: `Song ${String(n)}`, beats, applied: 0 })
  const block = (beats = 0, extra: Record<string, unknown> = {}) => ({ available: true, revision_id: REV1, songs: [song(1, beats), song(2)], pending: beats !== 0, stale: [], ...extra })
  const beat = (now: () => object, more: Routes) => page({ [`GET ${CLASS_PATH}`]: () => classBody({ beat_one: now() }), ...more })
  const LATER = 'Move beat 1 of Song 1 later'
  const PUT = `PUT ${CLASS_PATH}/beat-one/1`

  it('shows what the class holds when the change went through', async () => {
    let beats = 0
    await beat(() => block(beats), {
      [PUT]: () => {
        beats = 1
        return lost(undefined, new Headers())
      },
    })
    await press(LATER)
    expect(within(screen.getByTestId('beat-one')).queryByText(/had not gone through/)).toBeNull()
    expect(screen.getByTestId('beat-one-song-1')).toHaveTextContent('1 beat later')
  })

  it('says that it did not, and offers no other change while the first can still come', async () => {
    const api = await beat(() => block(), { [PUT]: never })
    await press(LATER)
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(within(screen.getByTestId('beat-one')).getByTestId('unknown-outcome')).toHaveTextContent('had not gone through, but it still can')
    expect(screen.getByRole('button', { name: LATER })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move beat 1 of Song 2 later' })).toBeDisabled()
    expect(api.to('PUT', `${CLASS_PATH}/beat-one/1`)).toHaveLength(1)
  })

  it('applies the fixes once: the same press again has the same key', async () => {
    const api = await beat(() => block(1), { 'POST /api/jobs': firstThen(lost, () => json(jobBody('queued', { id: REVISE_JOB, kind: 'refit_draft' }), 201)) })
    const apply = within(screen.getByTestId('beat-one-pending')).getByRole('button')
    fireEvent.click(apply)
    await settle()
    expect(unknown()).toHaveTextContent('nothing starts twice')
    fireEvent.click(within(screen.getByTestId('beat-one-pending')).getByRole('button'))
    await settle()
    const [a, b] = api.to('POST', '/api/jobs')
    expect(a?.headers.get('Idempotency-Key')).toBeTruthy()
    expect(b?.headers.get('Idempotency-Key')).toBe(a?.headers.get('Idempotency-Key'))
    expect(b?.body).toEqual(a?.body)
  })

  it.each(OVER)('after the page was left, and its fixes are %s: says so, and only the next press applies them anew', async (state) => {
    const fix = async () => {
      fireEvent.click(within(screen.getByTestId('beat-one-pending')).getByRole('button'))
      await settle()
    }
    const before = await beat(() => block(1), { 'POST /api/jobs': never })
    await fix()
    cleanup()
    const job = (now: string) => jobBody(now, { id: REVISE_JOB, kind: 'refit_draft' })
    const api = await beat(() => block(1), { 'POST /api/jobs': firstThen(() => json(job(state), 200), () => json(job('queued'), 201)) })
    await fix()
    expect(unknown()).toHaveTextContent(ended(state))
    await fix()
    const keys = api.to('POST', '/api/jobs').map((c) => c.headers.get('Idempotency-Key'))
    expect(keys[0]).toBe(before.to('POST', '/api/jobs')[0]?.headers.get('Idempotency-Key'))
    expect(keys[1]).not.toBe(keys[0])
    expect(unknown()).toBeNull()
  })
})

describe('Change it', () => {
  const run = { id: REVISE_JOB, kind: 'revise_draft', state: 'running' }
  const RUN: Routes = { [`GET /api/jobs/${REVISE_JOB}`]: jobBody('running', { id: REVISE_JOB, kind: 'revise_draft' }), [`GET /api/jobs/${REVISE_JOB}/events`]: openStream }
  const box = () => screen.getByLabelText('What should change?')
  const ask = async (text: string) => {
    fireEvent.change(box(), { target: { value: text } })
    fireEvent.submit(screen.getByRole('form', { name: 'Ask for a change' }))
    await settle()
  }

  it('keeps the text, and the same request again is the same change', async () => {
    const api = await page({ ...RUN, 'POST /api/jobs': firstThen(lost, () => json(jobBody('queued', { id: REVISE_JOB, kind: 'revise_draft' }), 201)) })
    await ask('More climbing')
    expect(unknown()).toHaveTextContent('nothing starts twice')
    expect(box()).toHaveValue('More climbing')
    await ask('More climbing')
    const [a, b] = api.to('POST', '/api/jobs')
    expect(b?.headers.get('Idempotency-Key')).toBe(a?.headers.get('Idempotency-Key'))
    expect(b?.body).toEqual(a?.body)
    expect(box()).toHaveValue('')
  })

  it('another request after a change that did start is refused, not a second change; its text stays', async () => {
    await page({ 'POST /api/jobs': firstThen(lost, () => reason(409, 'idempotency_mismatch')) })
    await ask('More climbing')
    await ask('Less climbing')
    expect(unknown()).toHaveTextContent('An earlier try did start after all')
    expect(box()).toHaveValue('Less climbing')
  })

  it('shows the change that did start, and what was typed meanwhile is kept', async () => {
    let started = false
    const answer = later()
    await page({
      ...RUN,
      [`GET ${CLASS_PATH}`]: () => classBody({ open_job: started ? run : null }),
      'POST /api/jobs': answer.handler,
    })
    await ask('More climbing')
    fireEvent.change(box(), { target: { value: 'And a longer cool down' } })
    await pass(ANSWER_TIMEOUT_MS)
    expect(unknown()).toBeInTheDocument()
    started = true
    await answer.give(json(jobBody('queued', { id: REVISE_JOB, kind: 'revise_draft' }), 201))
    expect(unknown()).toBeNull()
    expect(box()).toHaveValue('And a longer cool down')
  })
  const SWEDEBEAT = { connections: [...MOWL.connections, { ...MOWL.connections[0], id: 'c0000000-0000-4000-8000-000000000003', provider: 'swedebeat' }], swedebeat: { enabled: true, available: true, uses_swedebeat: true } }
  const STUDIO: Routes = {
    [`GET ${CLASS_PATH}/timeline`]: { revision_id: REV1, content_hash: 'a'.repeat(64), ...DRAFT_MIX, duration_sec: 1320, workout_sec: 1200, tracks: [], crossfades: [], intervals: [] },
    [`GET ${CLASS_PATH}/spotify-sync/${REV1}`]: { working_copy: null, final: null },
    [`GET ${CLASS_PATH}/outputs`]: { enabled_outputs: ['mowl'], outputs: [] },
    [`POST ${PREVIEW_PATH}`]: previewBody(),
  }
  it.each([
    ...OVER.map((state) => ({ state, kind: 'revise_draft', cls: {} })),
    ...OVER.map((state) => ({ state, kind: 'studio_revise', cls: { studio: true } })),
  ])('$kind, after the page was left and the change is $state: says so, keeps the text, and only the next press asks anew', async ({ state, kind, cls }) => {
    const job = (now: string) => jobBody(now, { id: REVISE_JOB, kind })
    const visit = (answer: Handler) => page({ ...RUN, ...STUDIO, 'GET /api/connections': SWEDEBEAT, 'POST /api/jobs': answer }, cls)
    const before = await visit(never)
    await ask('More climbing')
    cleanup()
    const api = await visit(firstThen(() => json(job(state), 200), () => json(job('queued'), 201)))
    await ask('More climbing')
    expect(unknown()).toHaveTextContent(ended(state))
    expect(box()).toHaveValue('More climbing')
    expect(within(unknown()!).queryByRole('link')).toBeNull() // it would load this page anew, without the text
    await ask('More climbing')
    const calls = api.to('POST', '/api/jobs')
    expect(calls[0]?.body).toMatchObject({ kind })
    expect(calls[0]?.headers.get('Idempotency-Key')).toBe(before.to('POST', '/api/jobs')[0]?.headers.get('Idempotency-Key'))
    expect(calls[1]?.headers.get('Idempotency-Key')).not.toBe(calls[0]?.headers.get('Idempotency-Key'))
    expect(box()).toHaveValue('')
  })
})
