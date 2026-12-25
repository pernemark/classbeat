import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { CLASS_PATH, REV1, REV2, classBody } from '../test/classFixtures'
import { CURRENT_PATH, EDITS_PATH, EDIT_PAGE, HASH1, HASH2, editorRoutes, overlayBody, refusal, staleAnswer, timelineBody } from '../test/editorApi'
import { json, type Handler } from '../test/fakeApi'
import { later, lost, open, pass, press, settle } from '../test/openApp'

// The editor's changes with no answer (#1652). Each names the draft it was made on, so the second of two is
// refused once the first was made; the page finds out by reading the class, and keeps what was typed.

const SAVED = { revision_id: REV2, number: 2, content_hash: HASH2, hints: [] }
const FAILED = 'The edit could not be made. Nothing changed. Try again in a moment.'
const NOT = /your change was not in the class/
const MOVED = /the class has changed since/
const UNREAD = /What you have typed is still here/

interface Server {
  moved: boolean
  down: boolean
}

/** The editor on a class whose draft and reachability a test changes; `POST /edits` is `answer`. */
async function editor(answer: (server: Server) => Handler, extra: Record<string, unknown> = {}) {
  const server: Server = { moved: false, down: false }
  const rev = () => (server.moved ? REV2 : REV1)
  const read = (body: () => object): Handler => () => (server.down ? Promise.reject(new TypeError('Failed to fetch')) : json(body()))
  const api = await open(EDIT_PAGE, {
    ...editorRoutes({
      [`GET ${CLASS_PATH}`]: read(() => classBody({ current_revision_id: rev() })),
      [`GET ${CLASS_PATH}/overlay`]: read(() => overlayBody(rev(), { undo: { revision_id: REV2, content_hash: HASH2 } })),
      [`GET ${CLASS_PATH}/timeline`]: read(() => timelineBody(rev())),
      [`POST ${EDITS_PATH}`]: answer(server),
      ...extra,
    }),
  })
  return { api, server, sent: () => api.to('POST', EDITS_PATH).map((call) => call.body) }
}

async function drag(times = 1) {
  const handle = screen.getByRole('slider', { name: /^End of block 1,/ })
  for (let i = 0; i < times; i++) fireEvent.keyDown(handle, { key: 'ArrowRight' })
  fireEvent.keyDown(handle, { key: 'Enter' })
  await settle()
}
const DRAG = (delta: number, base = REV1) => ({ base_revision_id: base, edit: { op: 'drag', block: 0, delta_sec: delta } })
const notice = () => screen.getByTestId('unknown-outcome')
const minutes = () => screen.getByLabelText<HTMLInputElement>(/^Class length/)

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('an edit with no answer', () => {
  it('that was not made is offered again, on the same draft', async () => {
    const { sent } = await editor(() => {
      let calls = 0
      return () => (calls++ === 0 ? lost(undefined, new Headers()) : json(SAVED))
    })
    await drag()
    expect(notice()).toHaveTextContent(NOT)
    await press('Make my edit again')
    expect(sent()).toEqual([DRAG(1), DRAG(1)])
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  })

  it('that was made is not offered again', async () => {
    const { sent } = await editor((server) => () => {
      server.moved = true
      return Promise.reject(new TypeError('Failed to fetch'))
    })
    await drag()
    expect(notice()).toHaveTextContent(MOVED)
    expect(screen.queryByRole('button', { name: 'Make my edit again' })).toBeNull()
    expect(sent()).toHaveLength(1)
  })

  it('that is made after the page looked is told apart when it is sent again', async () => {
    // The first one gets through between the look and the second press: the second is refused as stale.
    const { sent } = await editor((server) => {
      let calls = 0
      return () => {
        if (calls++ === 0) return Promise.reject(new TypeError('Failed to fetch'))
        server.moved = true
        return staleAnswer()
      }
    })
    await drag()
    await press('Make my edit again')
    expect(notice()).toHaveTextContent(MOVED)
    expect(screen.queryByText(/changed somewhere else/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Make my edit again' })).toBeNull()
    expect(sent()).toHaveLength(2)
  })

  it('stays in doubt when the next try fails without a reason or is not sent at all', async () => {
    const { sent } = await editor(() => {
      let calls = 0
      return () => (calls++ === 0 ? lost(undefined, new Headers()) : json({ detail: 'Not allowed' }, 403))
    })
    await drag()
    await press('Make my edit again')
    expect(sent()).toHaveLength(2)
    expect(screen.queryByText(FAILED)).toBeNull()
    expect(notice()).toHaveTextContent(NOT)
  })

  it('and still knows that edit when another one had no answer after it', async () => {
    await editor((server) => {
      let calls = 0
      return () => {
        if (calls++ < 2) return Promise.reject(new TypeError('Failed to fetch'))
        server.moved = true
        return staleAnswer()
      }
    })
    await drag()
    await drag(3)
    await drag()
    expect(notice()).toHaveTextContent(MOVED)
    expect(screen.queryByTestId('stale-notice')).toBeNull()
  })

  it('a first edit that fails without a reason is still said to have changed nothing', async () => {
    await editor(() => () => json({ detail: 'Not allowed' }, 403))
    await drag()
    expect(screen.getByText(FAILED)).toBeInTheDocument()
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  })

  it('a different edit that is refused as stale is still offered again', async () => {
    await editor((server) => {
      let calls = 0
      return () => {
        if (calls++ === 0) return Promise.reject(new TypeError('Failed to fetch'))
        server.moved = true
        return staleAnswer()
      }
    })
    await drag()
    await drag(3)
    expect(screen.getByTestId('stale-notice')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Make my edit again' })).toBeEnabled()
  })

  it('while nothing can be read the page and what was typed stay, and it can look again', async () => {
    const { server, sent } = await editor((s) => () => {
      s.down = true
      return Promise.reject(new TypeError('Failed to fetch'))
    })
    fireEvent.change(minutes(), { target: { value: '45' } })
    await press('Set length')
    expect(notice()).toHaveTextContent(UNREAD)
    expect(minutes()).toHaveValue(45)
    expect(screen.getByTestId('editor-timeline')).toBeInTheDocument()
    server.down = false
    await press('Check again')
    expect(notice()).toHaveTextContent(NOT)
    expect(minutes()).toHaveValue(45)
    expect(sent()).toHaveLength(1)
  })

  it('says that it looks while it does', async () => {
    const slow = later()
    let looks = 0
    await editor(() => lost, {
      [`GET ${CLASS_PATH}/overlay`]: ((body: unknown, headers: Headers) => (looks++ === 0 ? overlayBody(REV1) : slow.handler(body, headers))),
    })
    await drag()
    expect(within(notice()).getByRole('status')).toHaveTextContent('Checking what happened')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
    await slow.give(overlayBody(REV1))
    expect(notice()).toHaveTextContent(NOT)
  })
})

describe('an edit whose answer is late', () => {
  it('is used when nothing else was done since', async () => {
    const answer = later()
    const { server, api } = await editor(() => answer.handler)
    await drag()
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(notice()).toHaveTextContent(NOT)
    server.moved = true
    const looks = api.to('GET', `${CLASS_PATH}/overlay`).length
    await answer.give(SAVED)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(api.to('GET', `${CLASS_PATH}/overlay`)).toHaveLength(looks + 1)
  })

  it('changes nothing after a newer edit, and never takes what was typed', async () => {
    const answer = later()
    const { api } = await editor(() => answer.handler)
    await drag()
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    fireEvent.change(minutes(), { target: { value: '45' } })
    await drag(2) // the second edit, with no answer yet
    const looks = api.to('GET', `${CLASS_PATH}/overlay`).length
    await answer.give(refusal('class_busy')) // the first one's answer
    expect(screen.queryByText(/busy/i)).toBeNull()
    expect(api.to('GET', `${CLASS_PATH}/overlay`)).toHaveLength(looks)
    expect(minutes()).toHaveValue(45)
  })
})

describe('typed values', () => {
  it('survive the new draft that another edit makes', async () => {
    const { sent } = await editor((server) => () => {
      server.moved = true
      return json(SAVED)
    })
    fireEvent.click(within(screen.getByTestId('block-list')).getByRole('button', { name: /^2\. Climb/ }))
    await settle()
    fireEvent.change(minutes(), { target: { value: '45' } })
    const cue = screen.getByLabelText(/^Cue/)
    fireEvent.change(cue, { target: { value: 'Sit down slowly' } })
    fireEvent.change(screen.getByLabelText(/^Cadence from/), { target: { value: '61' } })
    const cut = within(screen.getByTestId('pin-0-end')).getByRole('spinbutton')
    fireEvent.change(cut, { target: { value: '600' } })
    fireEvent.click(screen.getByLabelText('Standing'))
    await settle()
    expect(sent()).toHaveLength(1)
    expect(minutes()).toHaveValue(45)
    expect(screen.getByLabelText(/^Cue/)).toHaveValue('Sit down slowly')
    expect(screen.getByLabelText(/^Cadence from/)).toHaveValue(61)
    expect(within(screen.getByTestId('pin-0-end')).getByRole('spinbutton')).toHaveValue(600)
  })
})

describe('undo with no answer', () => {
  const steps = (api: { to: (method: string, path: string) => { body: unknown }[] }) => api.to('POST', CURRENT_PATH).map((call) => call.body)
  const STEP = { revision_id: REV2, content_hash: HASH2, expected_current_id: REV1 }

  it('that was not made can be pressed again, for the same step', async () => {
    const { api } = await editor(() => lost, { [`POST ${CURRENT_PATH}`]: lost })
    await press('Undo')
    expect(notice()).toHaveTextContent(NOT)
    expect(screen.queryByRole('button', { name: 'Make my edit again' })).toBeNull()
    await press('Undo')
    expect(steps(api)).toEqual([STEP, STEP])
  })

  it('that was made shows the class as it is now, and undoes nothing more by itself', async () => {
    let undone = false
    const { api, server } = await editor(() => lost, {
      [`POST ${CURRENT_PATH}`]: () => {
        undone = true
        return Promise.reject(new TypeError('Failed to fetch'))
      },
      [`GET ${CLASS_PATH}/overlay`]: () => overlayBody(undone ? REV2 : REV1, { undo: { revision_id: REV2, content_hash: HASH1 } }),
      [`GET ${CLASS_PATH}/timeline`]: () => timelineBody(undone ? REV2 : REV1),
      [`GET ${CLASS_PATH}`]: () => classBody({ current_revision_id: undone ? REV2 : REV1 }),
    })
    expect(server.moved).toBe(false)
    await press('Undo')
    expect(notice()).toHaveTextContent(MOVED)
    expect(steps(api)).toHaveLength(1)
  })
})
