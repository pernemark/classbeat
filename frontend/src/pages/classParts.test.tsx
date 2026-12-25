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
  /** Without the page's own id of an edit, a new one each time (`editIds`). */
  const posts = () => api.calls.filter((c) => c.method !== 'GET')
  const writes = () => posts().map((c) => [c.path, Object.fromEntries(Object.entries(c.body as object).filter(([k]) => k !== 'edit_id'))])
  const editIds = () => posts().filter((c) => c.path === EDITS).map((c) => (c.body as { edit_id: string }).edit_id)
  return { api, writes, editIds, server }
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
    const { writes, editIds } = await page(server, { [`POST ${EDITS}`]: (body: unknown, headers: Headers) => (calls++ === 0 ? lost(body, headers) : server.store(body, headers)) })
    await goTo('Climb')
    tap(HARDER)
    tap(LONGER)
    await settle()
    await settle()
    expect(writes()).toHaveLength(1)
    expect(outcome()).toHaveTextContent('No answer came for “Climb: one zone harder”, and the class does not have it.')
    expect(outcome()).toHaveTextContent('If you press again now, it is made once only.')
    expect(outcome()).toHaveTextContent('1 press after it was not made either.')
    await press(HARDER)
    expect(writes()).toEqual([base(0, zone(6)), base(0, zone(6))])
    expect(new Set(editIds()).size).toBe(1) // the same press on the same version is the same edit
    expect(server.revisions).toHaveLength(2)
    await press(HARDER)
    expect(new Set(editIds()).size).toBe(2)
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

const OTHER_TAB = { op: 'set', block: 0, field: 'zone', value: 3 } as const
const LOST_AND_STORED = (server: Server): Handler => (body, headers) => {
  void server.store(body, headers)
  return lost(body, headers)
}

describe('two tabs and a lost answer', () => {
  it('a press that was never stored is not claimed, and another tab’s change is not taken back', async () => {
    const server = draftServer()
    const { writes } = await page(server, { [`POST ${EDITS}`]: lost })
    await goTo('Climb')
    server.change(OTHER_TAB)
    tap(HARDER)
    tap(LONGER)
    await settle()
    await settle()
    expect(outcome()).toHaveTextContent('No answer came for “Climb: one zone harder”. The class has another version now, and this is it.')
    expect(outcome()).toHaveTextContent('1 press after it was not made either.')
    expect(value('effort')).toBe('Zone 5')
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(screen.queryByTestId('ride-ghost')).toBeNull()
    expect([writes().length, server.state.current]).toEqual([1, 1])
  })

  it('nor one that was stored before the other tab changed the class again', async () => {
    const server = draftServer()
    await page(server, {
      [`POST ${EDITS}`]: (body: unknown, headers: Headers) => {
        void server.store(body, headers)
        server.change(OTHER_TAB)
        return lost(body, headers)
      },
    })
    await goTo('Climb')
    await press(HARDER)
    expect(outcome()).toHaveTextContent('The class has another version now')
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('an answered one that another tab changed again says both, and drops what waits', async () => {
    const server = draftServer()
    const { writes } = await page(server, {
      [`POST ${EDITS}`]: async (body: unknown, headers: Headers) => {
        await new Promise((resolve) => setTimeout(resolve, 100))
        const answer = server.store(body, headers)
        server.change(OTHER_TAB)
        return answer
      },
    })
    await goTo('Climb')
    tap(HARDER)
    tap(LONGER)
    await pass(200)
    await settle()
    await settle()
    expect(outcome()).toHaveTextContent('Made: “Climb: one zone harder”. The class was changed again somewhere else since')
    expect(outcome()).toHaveTextContent('1 press after it was not made either.')
    expect(writes()).toHaveLength(1)
  })

  it('knows its own by its id also where the server set the boundary on the beat', async () => {
    const server = draftServer()
    await page(server, {
      [`POST ${EDITS}`]: (body: unknown, headers: Headers) => {
        const { edit } = body as { edit: { steps: { delta_sec: number }[] } }
        for (const step of edit.steps) step.delta_sec += 4
        void server.store(body, headers)
        return lost(body, headers)
      },
    })
    await goTo('Climb')
    await press(LONGER)
    expect(outcome()).toHaveTextContent('Climb is 34 seconds longer. The change is set on the beat.')
    expect(button('Undo')).toBeInTheDocument()
  })

  const lostUndo = async (what: (server: Server, body: unknown, headers: Headers) => void) => {
    const server = draftServer()
    const pick: Handler = (body, headers) => {
      what(server, body, headers)
      return lost(body, headers)
    }
    await page(server, { [`POST ${CURRENT}`]: pick })
    await goTo('Climb')
    await press(HARDER)
    await press('Undo')
    return server
  }
  it('a lost undo that was made is found', async () => {
    const server = await lostUndo((s, body, headers) => void (s.routes[`POST ${CURRENT}`] as Handler)(body, headers))
    expect(server.state.current).toBe(0)
    expect(outcome()).toHaveTextContent('Undone.')
  })
  it('one that was not made says so', async () => {
    await lostUndo(() => undefined)
    expect(outcome()).toHaveTextContent('No answer came for “Undo”, and the class does not have it.')
  })
  it('one the class has moved past is not claimed', async () => {
    await lostUndo((s) => void s.change(OTHER_TAB))
    expect(outcome()).toHaveTextContent('No answer came for “Undo”. The class has another version now')
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })
})

describe('every state after a press ends, whatever its reads do', () => {
  const CLASS = `GET ${CLASS_PATH}`
  const OVERLAY = `GET ${CLASS_PATH}/overlay`
  const VERSION = `GET ${CLASS_PATH}/revisions/${idOf(1)}`
  const cut: Record<string, Handler> = { fails: () => json({}, 500), 'gets no answer': () => new Promise(() => undefined) }

  const sentAs: Record<string, { post: (server: Server) => Handler; said: string; after: string }> = {
    answered: { post: (s) => s.store, said: '“Climb: one zone harder” is stored, but the class could not be read again.', after: 'Climb is one zone harder.' },
    lost: { post: LOST_AND_STORED, said: 'No answer came for “Climb: one zone harder”, and the class could not be read.', after: 'Climb is one zone harder.' },
    stale: {
      post: (s) => (body, headers) => {
        if (s.revisions.length === 1) s.change(OTHER_TAB)
        return s.store(body, headers)
      },
      said: 'Not made: “Climb: one zone harder”. The class was changed somewhere else, and it could not be read.',
      after: 'Not made: “Climb: one zone harder”. The class was changed somewhere else',
    },
  }
  const cases = Object.keys(sentAs).flatMap((how) => [CLASS, VERSION, OVERLAY].flatMap((read) => Object.keys(cut).map((way) => [how, read, way] as const)))

  it.each(cases)('%s, and then %s %s', async (how, read, way) => {
    const { post, said, after } = sentAs[how]!
    const server = draftServer()
    let broken = false
    let first = true
    const whole = server.routes[read] as Handler
    const { writes } = await page(server, {
      [`POST ${EDITS}`]: (body: unknown, headers: Headers) => {
        if (!first) return server.store(body, headers)
        first = false
        broken = true
        return post(server)(body, headers)
      },
      [read]: (body: unknown, headers: Headers) => (broken ? cut[way]!(body, headers) : whole(body, headers)),
    })
    await goTo('Climb')
    await press(HARDER)
    await pass(80_000) // past every deadline
    await settle()
    expect(outcome()).toHaveTextContent(said)
    // Off, with its reason: nothing is kept to be made at some later time.
    expect(button(HARDER)).toHaveAccessibleDescription(/once the class has been read/)
    tap(HARDER)
    await settle()
    expect(writes()).toHaveLength(1)
    broken = false
    await press('Look again')
    await settle()
    expect(outcome()).toHaveTextContent(after)
    const effort = value('effort')
    await press(HARDER)
    expect(writes()).toHaveLength(2)
    expect(value('effort')).not.toBe(effort)
  })

  it('a read that fails again after Look again says so again', async () => {
    const server = draftServer()
    let broken = false
    const overlay = server.routes[OVERLAY] as Handler
    await page(server, {
      [`POST ${EDITS}`]: (body: unknown, headers: Headers) => {
        broken = true
        return server.store(body, headers)
      },
      [OVERLAY]: (body: unknown, headers: Headers) => (broken ? json({}, 500) : overlay(body, headers)),
    })
    await goTo('Climb')
    await press(HARDER)
    await press('Look again')
    expect(outcome()).toHaveTextContent('could not be read again')
    expect(button('Look again')).toBeInTheDocument()
  })

  it('presses that waited are not made once the class can be read again', async () => {
    const server = draftServer()
    let broken = false
    const overlay = server.routes[OVERLAY] as Handler
    const { writes } = await page(server, {
      [`POST ${EDITS}`]: (body: unknown, headers: Headers) => {
        broken = true
        return server.store(body, headers)
      },
      [OVERLAY]: (body: unknown, headers: Headers) => (broken ? json({}, 500) : overlay(body, headers)),
    })
    await goTo('Climb')
    tap(HARDER)
    tap(LONGER)
    await settle()
    await settle()
    expect(outcome()).toHaveTextContent('1 press after it was not made either.')
    broken = false
    await press('Look again')
    await pass(1000)
    expect(writes()).toHaveLength(1)
  })

  it.each([
    ['refused', 'Not made: “Climb: one zone harder”. That block is locked.', () => json({ detail: { reason: 'block_locked' } }, 409)],
    ['stale', 'The class does not have it', (server: Server) => server.stale()],
    ['lost for good', 'and the class does not have it.', () => Promise.reject(new TypeError('gone'))],
  ] as const)('a late answer: %s', async (how, text, answer) => {
    const server = draftServer()
    const wait: { give?: () => void } = {}
    const { writes } = await page(server, {
      [`POST ${EDITS}`]: () =>
        new Promise((resolve, reject) => {
          wait.give = () => void Promise.resolve(answer(server)).then(resolve, reject)
        }),
    })
    await goTo('Climb')
    tap(HARDER)
    await pass(36_000)
    await settle()
    expect(outcome()).toHaveTextContent('No answer came')
    wait.give?.()
    await settle()
    await settle()
    expect(outcome()).toHaveTextContent(how === 'stale' ? 'The class was changed somewhere else' : text)
    expect(screen.queryByText('Storing')).toBeNull()
    expect(button(HARDER)).toHaveAttribute('aria-disabled', 'false')
    expect(writes()).toHaveLength(1)
  })

  it('a session that cannot be read before the press sends nothing, and the next press works', async () => {
    const server = draftServer()
    let broken = false
    const session = server.routes['GET /api/auth/session'] as object
    const { writes } = await page(server, { 'GET /api/auth/session': () => (broken ? Promise.reject(new TypeError('gone')) : session) })
    await goTo('Climb')
    await press(HARDER) // uses up the token the page has
    broken = true
    await press(HARDER)
    expect(writes()).toHaveLength(1)
    expect(outcome()).toHaveTextContent('Not made: “Climb: one zone harder”.')
    broken = false
    await press(HARDER)
    expect(writes()).toHaveLength(2)
  })

  it('a draft that takes no edits after the press: the page says why', async () => {
    const server = draftServer()
    let changed = false
    const overlay = server.routes[OVERLAY] as Handler
    await page(server, {
      [`POST ${EDITS}`]: (body: unknown, headers: Headers) => {
        changed = true
        return server.store(body, headers)
      },
      [OVERLAY]: (body: unknown, headers: Headers) => (changed ? json({ detail: { reason: 'music_changed' } }, 409) : overlay(body, headers)),
    })
    await goTo('Climb')
    await press(HARDER)
    expect(screen.getByTestId('part-off')).toHaveTextContent('The analysis of this class’s music has expired')
  })

  it('a job that opens after the press: it does not say Storing while the job runs', async () => {
    const server = draftServer()
    const JOB = { id: 'b1111111-1111-4111-8111-111111111111', kind: 'save_workout', state: 'running' }
    await page(server, {
      [`GET /api/jobs/${JOB.id}`]: () => new Promise(() => undefined),
      [`GET /api/jobs/${JOB.id}/events`]: () => new Promise(() => undefined),
      [`POST ${EDITS}`]: (body: unknown, headers: Headers) => {
        const answer = server.store(body, headers)
        server.state.cls = { open_job_id: JOB.id, open_job: JOB }
        return answer
      },
    })
    await goTo('Climb')
    await press(HARDER)
    expect(screen.queryByText('Storing')).toBeNull()
    expect(value('effort')).toBe('Zone 6')
  })

  it('reads that never agree on the version stop, and can be asked for again', async () => {
    const server = draftServer()
    let apart = true
    const overlay = server.routes[OVERLAY] as Handler
    const { api } = await page(server, {
      [OVERLAY]: async (body: unknown, headers: Headers) => ({ ...((await overlay(body, headers)) as object), ...(apart ? { revision_id: idOf(7) } : {}) }),
    })
    await pass(5000)
    await settle()
    expect(screen.queryByTestId('part-controls')).toBeNull()
    const asked = api.to('GET', `${CLASS_PATH}/overlay`).length
    expect(asked).toBeLessThan(8)
    await pass(60_000)
    expect(api.to('GET', `${CLASS_PATH}/overlay`)).toHaveLength(asked)
    apart = false
    await press('Try again')
    expect(screen.getByTestId('part-controls')).toBeInTheDocument()
  })
})

describe('the ninth press, and the keyboard', () => {
  it('says that a press was not taken when as many as may wait do', async () => {
    const wait = later()
    const { writes } = await page(draftServer(), { [`POST ${EDITS}`]: wait.handler })
    await goTo('Climb')
    tap('Climb: one zone easier')
    for (let i = 0; i < 8; i += 1) tap(i % 2 ? 'Climb: one zone easier' : HARDER)
    expect(outcome()).toHaveTextContent('Storing')
    expect(outcome()).not.toHaveTextContent('not taken')
    tap(HARDER)
    expect(outcome()).toHaveTextContent('The last press was not taken')
    await settle()
    expect(writes()).toHaveLength(1)
  })

  it('the control of the press takes the focus when Undo goes away under it', async () => {
    await page()
    await goTo('Climb')
    await press(HARDER)
    button('Undo').focus()
    await press('Undo')
    expect(button(HARDER)).toHaveFocus()
  })

  it('and when Make it now does', async () => {
    const { server } = await page()
    await goTo('Climb')
    server.change(OTHER_TAB)
    await press(HARDER)
    button('Make it now').focus()
    await press('Make it now')
    expect(button(HARDER)).toHaveFocus()
  })

  it('a click on the message itself moves no focus', async () => {
    await page()
    await goTo('Climb')
    await press(HARDER)
    fireEvent.click(screen.getByText(/Climb is one zone harder/))
    expect(document.body).toHaveFocus()
    await pass(GHOST_MS) // the page draws again
    expect(document.body).toHaveFocus()
  })

  it('but never from where the user went meanwhile', async () => {
    await page()
    await goTo('Climb')
    await press(HARDER)
    const box = screen.getByLabelText('What should change?', { exact: false })
    button('Undo').focus()
    tap('Undo')
    box.focus()
    await settle()
    await settle()
    expect(box).toHaveFocus()
  })
})
