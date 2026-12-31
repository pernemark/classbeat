import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLASS_PATH, MOWL_CONNECTION } from '../test/classFixtures'
import { json, type Handler } from '../test/fakeApi'
import { CLASS_ID, JOB_ID } from '../test/jobFixtures'
import { CURRENT, EDITS, draftServer, idOf } from '../test/draftServer'
import { open, pass, settle } from '../test/openApp'
import { HASH, LIST_ID, SPOTIFY_ID, SPOTIFY_STATUS_OK, listBody } from '../test/songFixtures'

// Before an approval there is nothing to edit (ADR 0042 section 4): the controls under the ride write a
// wish in the message box, and only Send sends it (#1661, ADR 0043 section 4).

const PENDING = `${CLASS_PATH}/pending-messages`
const APPROVE = `/api/jobs/${JOB_ID}/approve`
const OK = { status: 'connected', last_error: null, connected_at: '2026-10-28T10:00:00Z', last_used_at: null }
const WAITS = {
  songs: { state: 'waiting', job_id: JOB_ID, revision_id: LIST_ID, content_hash: HASH, expires_at: null },
  open_job_id: JOB_ID,
  open_job: { id: JOB_ID, kind: 'design_with_songs', state: 'waiting_for_approval' },
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

async function page(cls: Record<string, unknown> = WAITS, origin = 'sketch') {
  const server = draftServer({ composer: true, fill_songs: { sketch_revision_id: idOf(0), attempt: 1, failure: 'no_songs' }, ...cls }, origin)
  const messages: unknown[] = []
  const stored: Handler = (body) => {
    const one = { ...(body as object), status: 'pending', reason: null, job_id: null, created_at: '2026-11-18T10:00:00Z' }
    messages.push(one)
    return json(one, 201)
  }
  const api = await open(`/classes/${CLASS_ID}`, {
    ...server.routes,
    'GET /api/connections': {
      connections: [{ id: MOWL_CONNECTION, provider: 'mowl', ...OK }, { id: SPOTIFY_ID, provider: 'spotify', ...OK }],
      composer_flow: true,
    },
    'GET /api/connections/spotify': SPOTIFY_STATUS_OK,
    'GET /api/music/mowl-playlists': { playlists: [] },
    [`GET ${CLASS_PATH}/interpretation`]: { interpret_job_id: JOB_ID, items: [], questions: [] },
    [`GET ${CLASS_PATH}/revisions/${LIST_ID}`]: listBody(),
    [`GET ${PENDING}`]: () => json({ messages }),
    [`POST ${PENDING}`]: stored,
    [`POST ${CLASS_PATH}/messages/submit`]: () => new Promise(() => undefined),
  })
  await settle()
  await settle()
  return { api, server, writes: () => api.calls.filter((c) => c.method !== 'GET').map((c) => c.path) }
}
const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
const box = () => screen.getByLabelText<HTMLTextAreaElement>('Tell classbeat what to change')
const type = (value: string) => {
  fireEvent.change(box(), { target: { value } })
}
const value = (which: string) => screen.getByTestId(`part-${which}`).querySelector('strong')?.textContent

describe.each([
  ['a list that waits', WAITS],
  ['a sketch', {}],
])('the controls under the ride before an approval: %s', (_, cls) => {
  it('write one sentence in the message box, and send nothing', async () => {
    const { writes, server } = await page(cls)
    await press('Climb')
    for (const name of ['Climb: 30 seconds longer', 'Climb: 30 seconds longer', 'Climb: one zone harder']) await press(name)
    fireEvent.click(screen.getByTestId('part-standing'))
    await pass(120_000)
    expect(box()).toHaveValue('Climb: 1 minute longer, one zone harder, seated at the top.')
    expect(screen.getByTestId('wish-said')).toHaveTextContent('In the message box: Climb: 1 minute longer, one zone harder, seated at the top.')
    expect([value('length'), value('effort')]).toEqual(['16:00', 'Zone 6'])
    expect(screen.queryByRole('link', { name: 'Fine-tune' })).toBeNull()
    expect(writes()).toEqual([])
    expect(server.revisions).toHaveLength(1)
  })

  it('leave a sentence that was changed by hand, and only Send sends', async () => {
    const { api, writes } = await page(cls)
    await press('Climb')
    await press('Climb: one zone harder')
    type('Climb: one zone harder, but only at the end.')
    await press('Climb: 30 seconds longer')
    const text = 'Climb: one zone harder, but only at the end. Climb: 30 seconds longer.'
    expect(box()).toHaveValue(text)
    expect(writes()).toEqual([])
    await press('Send')
    expect(api.to('POST', PENDING).map((c) => (c.body as { body: string }).body)).toEqual([text])
    expect(writes().filter((path) => path === EDITS || path === CURRENT)).toEqual([])
    expect(box()).toHaveValue('')
    // The message waits: the box takes nothing, and so do the controls.
    expect(screen.getByRole('button', { name: 'Climb: 30 seconds longer' })).toHaveAttribute('aria-disabled', 'true')
    await press('Climb: 30 seconds longer')
    expect(box()).toHaveValue('')
  })
})

describe('what is asked for', () => {
  it('is said on the control it was asked on, and on no other', async () => {
    await page()
    await press('Climb')
    const texts = () => ['part-length', 'part-effort', 'part-standing'].map((id) => /asked for/i.test(screen.getByTestId(id).textContent))
    expect(texts()).toEqual([false, false, false])
    await press('Climb: 30 seconds longer')
    expect(texts()).toEqual([true, false, false])
    await press('Climb: 30 seconds shorter')
    await press('Climb: one zone harder')
    expect(texts()).toEqual([false, true, false])
    fireEvent.click(screen.getByTestId('part-standing'))
    await settle()
    expect(texts()).toEqual([false, true, true])
    expect(screen.getByTestId('part-standing')).toHaveTextContent('Asked for: seated')
  })
})

describe('an unsent wish and the approval', () => {
  it('is said beside the button and in the sheet, and the approval does not send it', async () => {
    const { writes } = await page()
    const step = () => within(screen.getByTestId('class-step'))
    expect(step().queryByTestId('unsent-wish')).toBeNull()
    await press('Climb')
    await press('Climb: one zone harder')
    expect(step().getByTestId('unsent-wish')).toHaveTextContent('The wish in the message box is not sent. This would leave it out.')
    fireEvent.click(step().getByRole('button', { name: 'Approve and save' }))
    await settle()
    expect(within(screen.getByTestId('approve-sheet')).getByTestId('unsent-wish')).toBeInTheDocument()
    expect(writes()).not.toContain(APPROVE)
    await press('Cancel')
    type('')
    expect(step().queryByTestId('unsent-wish')).toBeNull()
  })

  it('is said beside the press that finds songs, in a class begun without MOWL (#1664)', async () => {
    const { api, writes } = await page({ fill_songs: null, music_decision: { state: 'decided', choice: 'request', playlists: 0 }, begun_without_mowl: true })
    const step = () => within(screen.getByTestId('class-step'))
    expect(step().getByRole('button', { name: 'Find songs' })).toBeEnabled()
    expect(step().queryByTestId('unsent-wish')).toBeNull()
    await press('Climb')
    await press('Climb: one zone harder')
    expect(step().getByTestId('unsent-wish')).toHaveTextContent('The wish in the message box is not sent. This would leave it out.')
    expect(writes()).toEqual([])
    await press('Send')
    expect(api.to('POST', PENDING)).toHaveLength(1)
    expect(screen.queryByTestId('unsent-wish')).toBeNull()
    // The message comes first: it may change the sketch the songs are for.
    expect(screen.queryByRole('button', { name: 'Find songs' })).toBeNull()
  })

  it('is not said of words that are no wish', async () => {
    await page()
    type('More rock')
    expect(screen.queryByTestId('unsent-wish')).toBeNull()
  })
})

describe('a composer class after its approval', () => {
  it('is edited directly, and a press writes nothing in the message box', async () => {
    const { api, server } = await page({ songs: { state: 'approved', job_id: JOB_ID, revision_id: LIST_ID, content_hash: HASH, expires_at: null } }, 'design_with_songs')
    await press('Climb')
    await press('Climb: one zone harder')
    await settle()
    expect(api.to('POST', EDITS)).toHaveLength(1)
    expect(server.revisions).toHaveLength(2)
    expect(box()).toHaveValue('')
    expect(screen.getByTestId('part-outcome')).toHaveTextContent('Climb is one zone harder.')
    expect(screen.queryByTestId('part-song')).toBeNull() // no swap after the approval
  })
})
