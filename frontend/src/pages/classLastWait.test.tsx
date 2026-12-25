import { act, fireEvent, renderHook, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClass } from '../api/classes'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { useHandoff } from '../hooks/useHandoff'
import { goTo, heldSession } from '../test/adminLeaving'
import { CLASS_PATH, MOWL_CONNECTION, REV1, REV2, classBody, classRoutes, revisionBody, summaryBody } from '../test/classFixtures'
import { CURRENT_PATH, EDITS_PATH, EDIT_PAGE, HASH2, editorRoutes, overlayBody, refusal } from '../test/editorApi'
import { SIGNED_IN, fakeApi, json, reason, type Handler } from '../test/fakeApi'
import { CLASS_ID, jobBody, openStream } from '../test/jobFixtures'
import { firstThen, later, open, pass, press, settle } from '../test/openApp'

// The last wait before a write of the class page and the editor is the read of the session (#1652). A press is
// sent after it, also when the user has left the page by then: they asked for it. Pressed again after coming back
// it is the same request, with the same key or for the same version, so the server does it once. Only a press that
// a newer one replaced is not sent.

const PAGE = `/en/classes/${CLASS_ID}`
const READING = 'd1111111-1111-4111-8111-111111111111'
const JOB = 'e1111111-1111-4111-8111-111111111111'
const NO_VERSION = { current_revision_id: null, current_revision_number: null, revision_count: 0 }
const LENGTH_Q = { topic: 'length', text: 'How long?', options: ['30 minutes', '60 minutes'], assumed_index: 0 }
const MOWL = {
  connections: [{ id: MOWL_CONNECTION, provider: 'mowl', status: 'connected', last_error: null, connected_at: '2026-10-01T10:00:00Z', last_used_at: null }],
}
const PLAYER = { status: 'connected', last_error: null, connected_at: '2026-11-10T10:00:00Z', link_enabled: true }
const SAVED = {
  count: 1, latest_revision_number: 1, latest_saved_at: '2026-10-29T11:00:00Z', latest_up_to_date: false,
  latest_saved_workout_id: 'd1111111-1111-4111-8111-111111111112', detached_count: 0,
}
const SONG = { song: 1, start: 0, end: 231, bpm: 128, estimate: false, title: 'Song 1', beats: 1, applied: 0 }
const BEATS = { beat_one: { available: true, revision_id: REV1, songs: [SONG], pending: true, stale: [] } }
const SPOTIFY = `${CLASS_PATH}/preview/spotify`
const ALIGNMENT = {
  revision_id: 'r1', map_version: 3, crossfade_ms: 10_000,
  songs: [{
    piece: 0, song: 1, title: 'Song 1', artist: 'Artist', length_ms: 200_000,
    analysis: { spotdown_job: 'job-1', sha256: 'ab'.repeat(32), timing_class: 'good' },
    alignment: { offset_ms: 0, source: 'spotdown' }, correction: null,
  }],
}

type Routes = Record<string, Handler | object>
const cls = (more: Record<string, unknown>, routes: Routes = {}): Routes => ({
  ...classRoutes({ cls: more, revisionBodies: { [REV2]: revisionBody(REV2, 2) } }),
  'GET /api/connections': MOWL,
  'GET /api/connections/player': PLAYER,
  ...routes,
})
const reading = (more: Record<string, unknown> = {}, body: Record<string, unknown> = {}): Routes => ({
  ...classRoutes({ cls: { ...NO_VERSION, ...body }, revisions: [] }),
  [`GET ${CLASS_PATH}/interpretation`]: { interpret_job_id: READING, refusal: null, design_job: null, items: [], ...more },
})
const inGroup = (group: string, button: string) => async () => {
  fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name: button }))
  await settle()
}

interface Case {
  name: string
  url?: string
  routes: Routes
  /** `METHOD /path`. */
  write: string
  before?: () => Promise<void>
  act: () => Promise<void>
  /** The server's answer when it went through; without it one that says nothing. */
  made?: () => unknown
}
const MADE_JOB = 'e2222222-2222-4222-8222-222222222222'
const job = (kind: string) => () => json({ ...jobBody('queued', { id: MADE_JOB, kind }), job_id: MADE_JOB }, 201)
const CASES: Case[] = [
  { name: 'Save to MOWL', routes: cls({}), write: 'POST /api/jobs', before: () => press('Save to MOWL'), act: inGroup('Confirm', 'Save to MOWL'), made: job('save_workout') },
  { name: 'Update workout', routes: cls({ saved: SAVED }), write: 'POST /api/jobs', before: () => press('Update workout'), act: inGroup('Confirm', 'Update workout'), made: job('update_workout') },
  { name: 'Send to player', routes: cls({}), write: 'POST /api/jobs', before: () => press('Send to player'), act: inGroup('Send to classbeat-player', 'Send to player'), made: job('send_to_player') },
  {
    name: 'Delete class',
    routes: cls({}),
    write: `DELETE ${CLASS_PATH}`,
    before: async () => {
      fireEvent.pointerDown(screen.getByRole('button', { name: 'More actions' }), { button: 0, ctrlKey: false })
      await settle()
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete class' }))
      await settle()
    },
    act: () => press('Yes, delete'),
    made: () => ({ deleted: true, mowl_workouts_kept: 1, note: 'x' }),
  },
  {
    name: 'Duplicate',
    routes: cls({}),
    write: `POST ${CLASS_PATH}/duplicate`,
    before: async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /^Duplicate/ })[0]!)
      await settle()
    },
    act: async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Duplicate' }))
      await settle()
    },
    made: () => json({ class_id: 'c9999999-9999-4999-8999-999999999999', revision_id: REV2 }, 201),
  },
  {
    name: 'a change by chat',
    routes: cls({}),
    write: 'POST /api/jobs',
    act: async () => {
      fireEvent.change(screen.getByLabelText('What should change?'), { target: { value: 'More climbing' } })
      fireEvent.submit(screen.getByRole('form', { name: 'Ask for a change' }))
      await settle()
    },
    made: job('revise_draft'),
  },
  {
    name: 'Use this version',
    routes: cls({ current_revision_id: REV2, current_revision_number: 2, revision_count: 2 }, {
      [`GET ${CLASS_PATH}/revisions`]: { revisions: [summaryBody(REV1, 1, { is_current: false }), summaryBody(REV2, 2, { is_current: true })] },
    }),
    write: `POST ${CURRENT_PATH}`,
    act: async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Use this version 1' })[0]!)
      await settle()
    },
  },
  { name: 'a move of beat 1', routes: cls(BEATS), write: `PUT ${CLASS_PATH}/beat-one/1`, act: () => press('Move beat 1 of Song 1 later') },
  {
    name: 'the fixes of beat 1',
    routes: cls(BEATS),
    write: 'POST /api/jobs',
    act: async () => {
      fireEvent.click(within(screen.getByTestId('beat-one-pending')).getByRole('button'))
      await settle()
    },
    made: job('refit_draft'),
  },
  {
    name: 'the stop of a run',
    routes: cls({ open_job: { id: JOB, kind: 'save_workout', state: 'running' } }, {
      [`GET /api/jobs/${JOB}`]: jobBody('running', { id: JOB, kind: 'save_workout' }),
      [`GET /api/jobs/${JOB}/events`]: openStream,
    }),
    write: `POST /api/jobs/${JOB}/cancel`,
    act: () => press('Stop'),
  },
  {
    name: 'an edit',
    url: EDIT_PAGE,
    routes: editorRoutes({}),
    write: `POST ${EDITS_PATH}`,
    act: async () => {
      const handle = screen.getByRole('slider', { name: /^End of block 1,/ })
      fireEvent.keyDown(handle, { key: 'ArrowRight' })
      fireEvent.keyDown(handle, { key: 'Enter' })
      await settle()
    },
    made: () => ({ revision_id: REV2, number: 2, content_hash: HASH2, hints: [] }),
  },
  {
    name: 'an undo',
    url: EDIT_PAGE,
    routes: editorRoutes({ [`GET ${CLASS_PATH}/overlay`]: () => overlayBody(REV1, { undo: { revision_id: REV2, content_hash: HASH2 } }) }),
    write: `POST ${CURRENT_PATH}`,
    act: () => press('Undo'),
  },
  {
    name: 'a timing correction',
    url: EDIT_PAGE,
    routes: editorRoutes({
      [`GET ${CLASS_PATH}`]: classBody({ spotify: true }),
      [`GET ${CLASS_PATH}/overlay`]: () => refusal('edit_unavailable'),
      'GET /api/connections/spotify': () => json({}, 500),
      [`GET ${SPOTIFY}/alignment`]: ALIGNMENT,
    }),
    write: `PUT ${SPOTIFY}/corrections/1`,
    act: async () => {
      fireEvent.click(screen.getByTestId('nudge-plus-1000'))
      await settle()
    },
  },
  { name: 'the design from a reading', routes: reading(), write: `POST ${CLASS_PATH}/design-from-interpretation`, act: () => press('Design this class') },
  {
    name: 'other answers to a reading',
    routes: reading({ questions: [LENGTH_Q] }),
    write: `POST ${CLASS_PATH}/reread`,
    before: async () => {
      fireEvent.click(screen.getByRole('radio', { name: /60 minutes/ }))
      await settle()
    },
    act: () => press('Update the reading'),
  },
  { name: 'Interpret again', routes: reading({ refusal: { reason: 'not_connected' } }), write: `POST ${CLASS_PATH}/interpret-again`, act: () => press('Interpret again') },
  { name: 'Try again after a refusal', routes: reading({ refusal: { reason: 'busy' } }), write: `POST ${CLASS_PATH}/design-from-interpretation`, act: () => press('Try again') },
]

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
})

describe.each(CASES)('$name, while the session is read before it', ({ url = PAGE, routes, write, before, act: go, made }) => {
  const path = write.split(' ')[1]!
  const pressed = async () => {
    const session = heldSession(SIGNED_IN)
    // One effect per key, or without one per version and content, as the server does it.
    const effects = new Set<string>()
    const api = await open(url, {
      [`GET /api/jobs/${MADE_JOB}`]: jobBody('running', { id: MADE_JOB }),
      [`GET /api/jobs/${MADE_JOB}/events`]: openStream,
      ...routes,
      'GET /api/auth/session': session.route,
      [write]: (body, headers) => {
        effects.add(headers.get('Idempotency-Key') ?? JSON.stringify(body ?? null))
        return made?.() ?? reason(409, 'x')
      },
    })
    await before?.()
    session.hold()
    await go()
    const sent = () => api.to(write.split(' ')[0]!, path)
    expect(sent()).toHaveLength(0)
    return { session, sent, effects }
  }

  it('is sent once, also when the page is left, and leaves the user where they are', async () => {
    const { session, sent } = await pressed()
    await goTo('/en/nowhere')
    await session.give()
    await pass(1000)
    expect(sent()).toHaveLength(1)
    expect(window.location.pathname).toBe('/en/nowhere')
  })

  it('is one with a second press after coming back, which overtakes it', async () => {
    const { session, sent, effects } = await pressed()
    await goTo('/en/nowhere')
    session.release()
    await goTo(url)
    await before?.()
    await go()
    expect(sent()).toHaveLength(1)
    if (made) expect(Object.keys(sessionStorage).filter((k) => k.startsWith('classbeat.design-again-key.'))).toEqual([]) // it went through
    const there = window.location.pathname
    await session.give()
    await pass(1000)
    const [second, first] = sent()
    expect(first?.body).toEqual(second?.body)
    expect(first?.headers.get('Idempotency-Key')).toBe(second?.headers.get('Idempotency-Key'))
    expect(effects.size).toBe(1)
    expect(window.location.pathname).toBe(there)
  })

  it('is sent once when the page stays', async () => {
    const { session, sent } = await pressed()
    await session.give()
    expect(sent()).toHaveLength(1)
  })
})

describe('a hand-off whose page stays', () => {
  it('sends the design although the effect that asked for it has run again', async () => {
    const session = heldSession(SIGNED_IN)
    const DESIGN = `${CLASS_PATH}/design-from-interpretation`
    const api = fakeApi({ ...reading(), 'GET /api/auth/session': session.route, [`POST ${DESIGN}`]: () => reason(409, 'x') })
    window.history.replaceState(null, '', PAGE)
    const summary = await getClass(CLASS_ID)
    const { result, rerender } = renderHook(({ now }) => useHandoff(now, () => undefined), { initialProps: { now: summary } })
    await settle()
    session.hold()
    act(() => {
      result.current.confirmation?.onDesign()
    })
    await settle()
    expect(api.to('POST', DESIGN)).toHaveLength(0)
    rerender({ now: { ...summary, currentRevisionId: REV1 } })
    await session.give()
    expect(api.to('POST', DESIGN)).toHaveLength(1)
  })

  it('does not read again for answers that the instructor has gone on from, when their security token was refused', async () => {
    const answer = later()
    const REREAD = `${CLASS_PATH}/reread`
    const api = await open(PAGE, {
      ...reading({ questions: [LENGTH_Q] }),
      [`POST ${REREAD}`]: firstThen(answer.handler, () => reason(409, 'x')),
      [`POST ${CLASS_PATH}/design-from-interpretation`]: () => new Promise(() => undefined),
    })
    fireEvent.click(screen.getByRole('radio', { name: /60 minutes/ }))
    await press('Update the reading')
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    fireEvent.click(screen.getByRole('radio', { name: /30 minutes/ }))
    await press('Design this class')
    await answer.give(reason(403, 'csrf_token_invalid'))
    await pass(1000)
    expect(api.to('POST', REREAD)).toHaveLength(1)
  })
})

describe('an edit that a newer one replaced', () => {
  it('is not sent again when its security token was refused', async () => {
    const first = later()
    const api = await open(EDIT_PAGE, editorRoutes({ [`POST ${EDITS_PATH}`]: firstThen(first.handler, () => new Promise(() => undefined)) }))
    const drag = async (times: number) => {
      const handle = screen.getByRole('slider', { name: /^End of block 1,/ })
      for (let i = 0; i < times; i++) fireEvent.keyDown(handle, { key: 'ArrowRight' })
      fireEvent.keyDown(handle, { key: 'Enter' })
      await settle()
    }
    await drag(1)
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    await drag(2)
    expect(api.to('POST', EDITS_PATH)).toHaveLength(2)
    await first.give(reason(403, 'csrf_token_invalid'))
    await pass(1000)
    expect(api.to('POST', EDITS_PATH)).toHaveLength(2)
  })
})
