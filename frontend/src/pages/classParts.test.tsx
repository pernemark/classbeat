import { fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GHOST_MS } from '../hooks/ride/usePartEdits'
import { CLASS_PATH } from '../test/classFixtures'
import { json, type Handler } from '../test/fakeApi'
import { CLASS_ID } from '../test/jobFixtures'
import { CURRENT, EDITS, draftServer, idOf } from '../test/draftServer'
import { later, lost, open, pass, settle } from '../test/openApp'

// The controls under the ride on a class whose draft can be edited (#1661, ADR 0042 sections 3 and 4).

const PAGE = `/classes/${CLASS_ID}`
type Server = ReturnType<typeof draftServer>

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

async function page(server: Server = draftServer(), more: Record<string, Handler | object> = {}) {
  const api = await open(PAGE, { ...server.routes, ...more })
  await settle()
  const writes = () => api.calls.filter((c) => c.method !== 'GET').map((c) => [c.path, c.body])
  return { api, writes, server }
}
const button = (name: string) => screen.getByRole('button', { name })
/** Presses and does not wait. */
const tap = (name: string) => {
  fireEvent.click(button(name))
}
const press = async (name: string) => {
  tap(name)
  await settle()
  await settle()
}
const goTo = async (part: string) => {
  await press(part)
}
const LONGER = 'Climb: 30 seconds longer'
const HARDER = 'Climb: one zone harder'
const value = (which: 'length' | 'effort') => screen.getByTestId(`part-${which}`).querySelector('strong')?.textContent
const outcome = () => screen.getByTestId('part-outcome')
const zone = (n: number) => ({ op: 'set', block: 1, field: 'zone', value: n })
const base = (n: number, edit: unknown) => [EDITS, { base_revision_id: idOf(n), edit }]

describe('a press under the ride', () => {
  it('is one edit, one revision and one undo', async () => {
    const { writes, server } = await page()
    await goTo('Climb')
    expect([value('length'), value('effort')]).toEqual(['15:00', 'Zone 5'])
    await press(LONGER)
    expect(writes()).toEqual([
      base(0, { op: 'steps', steps: [{ op: 'drag', block: 2, delta_sec: 30 }, { op: 'drag', block: 1, delta_sec: 30 }] }),
    ])
    expect(server.revisions).toHaveLength(2)
    expect(value('length')).toBe('15:30')
    expect(outcome()).toHaveTextContent('Climb is 30 seconds longer. Cool down takes the difference, so the class keeps its length.')
    await press('Undo')
    expect(writes().slice(1)).toEqual([[CURRENT, { revision_id: idOf(0), content_hash: 'cd', expected_current_id: idOf(1) }]])
    expect([server.state.current, value('length')]).toEqual([0, '15:00'])
    expect(outcome()).toHaveTextContent('Undone. The class is as it was before.')
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('asks nothing first, and shows the ride as it was behind the new one for a while', async () => {
    await page()
    await goTo('Climb')
    expect(screen.queryByTestId('ride-ghost')).toBeNull()
    await press(HARDER)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('ride-ghost')).toBeInTheDocument()
    await pass(GHOST_MS)
    expect(screen.queryByTestId('ride-ghost')).toBeNull()
    expect(outcome()).toHaveTextContent('Climb is one zone harder.')
    expect(button('Undo')).toBeInTheDocument()
  })

  it('keeps the ride and the place on the page while the new version is read', async () => {
    const wait = later()
    const server = draftServer()
    const stored = server.routes[`GET ${CLASS_PATH}/revisions/${idOf(1)}`] as Handler
    await page(server, { [`GET ${CLASS_PATH}/revisions/${idOf(1)}`]: wait.handler })
    await goTo('Climb')
    await press(HARDER)
    expect(screen.getByTestId('ride-light')).toHaveTextContent('Climb')
    expect(value('effort')).toBe('Zone 6') // what it will be
    expect(outcome()).toHaveTextContent('Storing')
    await wait.give(stored(undefined, new Headers()))
    expect(screen.getByTestId('ride-light')).toHaveTextContent('Zone 6')
  })

  it('leaves the place in its part when the part gets shorter under it', async () => {
    await page()
    await goTo('Climb')
    const slider = screen.getByRole('slider')
    fireEvent.change(slider, { target: { value: '1190' } }) // ten seconds before it ends
    await press('Climb: 30 seconds shorter')
    expect(value('length')).toBe('14:30')
    expect(screen.getByRole('group', { name: 'Change Climb' })).toBeInTheDocument()
    expect(slider).toHaveValue('1169')
  })

  it('of the last part changes the class’s own length', async () => {
    const { writes } = await page()
    await goTo('Cool down')
    await press('Cool down: 30 seconds longer')
    expect(writes()).toEqual([base(0, { op: 'duration', total_sec: 1350 })])
    expect(outcome()).toHaveTextContent('Cool down is 30 seconds longer. The class is now 22:30.')
    expect(screen.getByTestId('duration')).toHaveTextContent('22:30')
  })

  it('says seated or standing, and that MOWL has the earlier version', async () => {
    const saved = { count: 1, latest_revision_number: 1, latest_saved_at: '2026-10-29T10:00:00Z', latest_up_to_date: false, latest_saved_workout_id: 'w1' }
    const { writes } = await page(draftServer({ saved }))
    await goTo('Climb')
    await press('Stay seated Now standing at the top')
    expect(writes()).toEqual([base(0, { op: 'set', block: 1, field: 'standing', value: false })])
    expect(outcome()).toHaveTextContent('Climb is seated all the way. MOWL has the earlier version until you update it.')
  })

  it('is made once while its key is held down', async () => {
    await page()
    await goTo('Climb')
    expect(fireEvent.keyDown(button(HARDER), { key: 'Enter' })).toBe(true)
    expect(fireEvent.keyDown(button(HARDER), { key: 'Enter', repeat: true })).toBe(false) // no click follows
  })
})

describe('presses in quick succession', () => {
  it('wait for each other, each on the version the one before it made', async () => {
    const server = draftServer()
    let openNow = 0
    let most = 0
    const slow: Handler = async (body, headers) => {
      openNow += 1
      most = Math.max(most, openNow)
      await new Promise((resolve) => setTimeout(resolve, 300))
      openNow -= 1
      return server.store(body, headers)
    }
    const { writes } = await page(server, { [`POST ${EDITS}`]: slow })
    await goTo('Climb')
    tap(HARDER)
    tap(LONGER)
    tap(LONGER)
    await pass(10)
    // The values say at once what is on its way, and nothing more is sent.
    expect([value('length'), value('effort'), writes().length]).toEqual(['16:00', 'Zone 6', 1])
    for (let i = 0; i < 4; i += 1) {
      await pass(400)
      await settle()
    }
    expect(writes().map(([, body]) => (body as { base_revision_id: string }).base_revision_id)).toEqual([idOf(0), idOf(1), idOf(2)])
    expect([most, server.revisions.length, server.state.current]).toEqual([1, 4, 3])
    expect([value('length'), value('effort')]).toEqual(['16:00', 'Zone 6'])
    // One undo takes back one press.
    tap('Undo')
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    await settle()
    await settle()
    expect(server.state.current).toBe(2)
  })

  it('a refusal stops the ones that wait, says why, and offers the chat, which sends nothing', async () => {
    const refuse: Handler = () => json({ detail: { reason: 'class_length_out_of_tolerance' } }, 409)
    const { writes, server } = await page(draftServer(), { [`POST ${EDITS}`]: refuse })
    await goTo('Cool down')
    tap('Cool down: 30 seconds longer')
    tap('Cool down: one zone harder')
    await settle()
    await settle()
    expect(writes()).toHaveLength(1)
    expect(server.revisions).toHaveLength(1)
    expect(outcome()).toHaveTextContent('Not made: “Cool down: 30 seconds longer”. The class would no longer fit its music')
    expect(outcome()).toHaveTextContent('Songs play whole')
    expect(outcome()).toHaveTextContent('1 press after it was not made either.')
    expect(value('length')).toBe('2:00')
    await press('Ask for it in the chat')
    expect(screen.getByLabelText('What should change?', { exact: false })).toHaveValue('Cool down: 30 seconds longer.')
    expect(screen.getByLabelText('What should change?', { exact: false })).toHaveFocus()
    expect(writes()).toHaveLength(1)
  })
})

describe('a base that is not the newest', () => {
  it('stores nothing over the other change, and offers the press again where it still means the same', async () => {
    const { writes, server } = await page()
    await goTo('Climb')
    server.change({ op: 'set', block: 0, field: 'zone', value: 3 }) // another tab
    await press(HARDER)
    expect(server.revisions).toHaveLength(2)
    expect(outcome()).toHaveTextContent('Not made: “Climb: one zone harder”. The class was changed somewhere else')
    await press('Make it now')
    expect(writes()).toEqual([base(0, zone(6)), base(1, zone(6))])
    expect(outcome()).toHaveTextContent('Climb is one zone harder.')
  })

  it('does not offer it where the part is another one now', async () => {
    const { server, writes } = await page()
    await goTo('Climb')
    server.change(zone(3) as never)
    await press(HARDER)
    expect(screen.queryByRole('button', { name: 'Make it now' })).toBeNull()
    expect(value('effort')).toBe('Zone 3')
    expect(writes()).toHaveLength(1)
  })

  it('undoes nothing but the press it stands under', async () => {
    const { server } = await page()
    await goTo('Climb')
    await press(HARDER)
    server.change({ op: 'set', block: 0, field: 'zone', value: 3 })
    await press('Undo')
    expect(server.state.current).toBe(2)
    expect(outcome()).toHaveTextContent('Not made: “Undo”')
  })
})

describe('an answer that does not come', () => {
  it('is looked for in the class: a stored edit is found, with its undo, and never sent again', async () => {
    const server = draftServer()
    const { writes } = await page(server, {
      [`POST ${EDITS}`]: (body: unknown, headers: Headers) => {
        void server.store(body, headers)
        return lost(body, headers)
      },
    })
    await goTo('Climb')
    await press(HARDER)
    expect(outcome()).toHaveTextContent('Climb is one zone harder.')
    expect(value('effort')).toBe('Zone 6')
    expect(writes()).toHaveLength(1)
    await press('Undo')
    expect(server.state.current).toBe(0)
  })

  it('says so when the class does not have it, and lets the user press again on the same base', async () => {
    const server = draftServer()
    let calls = 0
    const { writes } = await page(server, { [`POST ${EDITS}`]: (body: unknown, headers: Headers) => (calls++ === 0 ? lost(body, headers) : server.store(body, headers)) })
    await goTo('Climb')
    tap(HARDER)
    tap(LONGER)
    await settle()
    await settle()
    expect(writes()).toHaveLength(1)
    expect(outcome()).toHaveTextContent('No answer came for “Climb: one zone harder”, and the class does not have it.')
    expect(outcome()).toHaveTextContent('it is never made twice')
    await press(HARDER)
    expect(writes()).toEqual([base(0, zone(6)), base(0, zone(6))])
    expect(server.revisions).toHaveLength(2)
  })

  it('takes a late one: the page says it is waiting, and the edit counts when it comes', async () => {
    const server = draftServer()
    const { writes } = await page(server, {
      [`POST ${EDITS}`]: async (body: unknown, headers: Headers) => {
        await new Promise((resolve) => setTimeout(resolve, 60_000))
        return server.store(body, headers)
      },
    })
    await goTo('Climb')
    tap(HARDER)
    await pass(36_000)
    await settle()
    expect(outcome()).toHaveTextContent('No answer came')
    await pass(30_000)
    await settle()
    expect(outcome()).toHaveTextContent('Climb is one zone harder.')
    expect(writes()).toHaveLength(1)
  })

  it('an undo answered `busy` after it was stored is found, and never sent again', async () => {
    const server = draftServer()
    const pick = server.routes[`POST ${CURRENT}`] as Handler
    const { writes } = await page(server, {
      [`POST ${CURRENT}`]: (body: unknown, headers: Headers) => {
        void pick(body, headers)
        return json({ detail: { reason: 'busy' } }, 503)
      },
    })
    await goTo('Climb')
    await press(HARDER)
    await press('Undo')
    expect(outcome()).toHaveTextContent('Undone.')
    expect(writes()).toHaveLength(2)
  })

  it('treats a server error after the write the same way', async () => {
    const server = draftServer()
    await page(server, {
      [`POST ${EDITS}`]: (body: unknown, headers: Headers) => {
        void server.store(body, headers)
        return json({ detail: { reason: 'internal' } }, 502)
      },
    })
    await goTo('Climb')
    await press(HARDER)
    expect(outcome()).toHaveTextContent('Climb is one zone harder.')
  })
})

describe('where a press cannot be made', () => {
  it('the control says why, keeps its place and sends nothing', async () => {
    const server = draftServer()
    server.state.records = [{ type: 'lock', segment_kind: 'main', span: [300_000, 900_000], scope: 'all' }]
    const { writes } = await page(server)
    await goTo('Climb')
    for (const name of [LONGER, 'Climb: 30 seconds shorter', HARDER]) {
      expect(button(name)).toHaveAttribute('aria-disabled', 'true')
      tap(name)
    }
    expect(button(HARDER)).toHaveAccessibleDescription('Effort: something here is locked. Unlock it in Fine-tune.')
    await settle()
    expect(writes()).toEqual([])
    await goTo('Warm up') // the locked block gives no time either
    expect(button('Warm up: 30 seconds longer')).toHaveAttribute('aria-disabled', 'true')
    expect(button('Warm up: one zone harder')).toHaveAttribute('aria-disabled', 'false')
  })

  const JOB = { id: 'b1111111-1111-4111-8111-111111111111', kind: 'save_workout', state: 'running' }
  it.each([
    ['a class with no music', { soundless: true, spotify: false }, 'The parts of a class with no music cannot be changed here.'],
    ['a running class', { sport: 'running' }, 'The parts of a running class cannot be changed here.'],
  ])('%s: one sentence, and no request for edits', async (_, cls, text) => {
    const { api } = await page(draftServer(cls))
    expect(screen.getByTestId('part-off')).toHaveTextContent(text)
    expect(screen.queryByTestId('part-controls')).toBeNull()
    expect(api.to('GET', `${CLASS_PATH}/overlay`)).toEqual([])
  })

  it.each([
    ['edit_unavailable', 'The parts of this version cannot be changed here.'],
    ['music_changed', 'The analysis of this class’s music has expired'],
  ])('a draft the server does not edit (%s)', async (reason, text) => {
    await page(draftServer(), { [`GET ${CLASS_PATH}/overlay`]: () => json({ detail: { reason } }, 409) })
    expect(screen.getByTestId('part-off')).toHaveTextContent(text)
  })

  it('while a job of the class is open the values stand and nothing is sent', async () => {
    const { writes } = await page(draftServer({ open_job_id: JOB.id, open_job: JOB }), {
      [`GET /api/jobs/${JOB.id}`]: () => new Promise(() => undefined),
      [`GET /api/jobs/${JOB.id}/events`]: () => new Promise(() => undefined),
    })
    await goTo('Climb')
    expect(value('length')).toBe('15:00')
    tap(HARDER)
    await settle()
    expect(button(HARDER)).toHaveAccessibleDescription(/Something is being made or saved/)
    expect(writes()).toEqual([])
  })

  it('while the save is being confirmed', async () => {
    const { writes } = await page()
    await goTo('Climb')
    await press('Save to MOWL')
    tap(HARDER)
    await settle()
    expect(writes()).toEqual([])
  })

  it('a press that waits when a save begins is dropped, and never made after it', async () => {
    const wait = later()
    const server = draftServer()
    const { writes } = await page(server, { [`POST ${EDITS}`]: wait.handler })
    await goTo('Climb')
    tap(HARDER)
    tap(LONGER)
    await settle()
    await press('Save to MOWL')
    await press('Cancel')
    await wait.give(await server.change(zone(6) as never))
    await settle()
    await settle()
    expect(writes()).toHaveLength(1)
    expect(server.state.current).toBe(1)
    expect(value('length')).toBe('15:00')
  })

  it('an older version has none', async () => {
    const server = draftServer()
    await page(server)
    await goTo('Climb')
    await press(HARDER)
    tap('View version 1')
    await settle()
    expect(screen.queryByTestId('part-controls')).toBeNull()
  })

  it('a read that fails says so with a retry, and never counts as no', async () => {
    let fail = true
    const server = draftServer()
    const overlay = server.routes[`GET ${CLASS_PATH}/overlay`] as Handler
    await page(server, { [`GET ${CLASS_PATH}/overlay`]: (b: unknown, h: Headers) => (fail ? json({}, 500) : overlay(b, h)) })
    expect(screen.queryByTestId('part-controls')).toBeNull()
    fail = false
    await press('Try again')
    expect(screen.getByTestId('part-controls')).toBeInTheDocument()
  })

  it('the full editor stays at its address', async () => {
    await page()
    expect(screen.getByRole('link', { name: 'Fine-tune' })).toHaveAttribute('href', `/en${PAGE}/edit`)
  })
})
