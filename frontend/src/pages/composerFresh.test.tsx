import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { CLASS_PATH, CONTENT, REV1, revisionBody, summaryBody } from '../test/classFixtures'
import { APPROVE, HASH2, JOB2, LIST2, PAGE, PENDING, approvals, bar, held, inSheet, opened, setup, sheet, waiting } from '../test/composerApproval'
import { json, reason } from '../test/fakeApi'
import { JOB_ID, jobBody } from '../test/jobFixtures'
import { pass, settle } from '../test/openApp'
import { renderAt } from '../test/render'
import { listBody, HASH, LIST_ID } from '../test/songFixtures'

// The approval never acts on something the instructor has already gone past (PR #1670's review, ADR 0038
// section 8): what is fresh, stale, unknown or failed, in every order the answers can come.

/** Why the step waits; with the sheet open the bar and the sheet say the same. */
const wait = () => {
  const said = new Set(screen.queryAllByTestId('step-wait').map((one) => one.getAttribute('data-wait')))
  expect(said.size).toBeLessThanOrEqual(1)
  return [...said][0] ?? null
}
const storedMessage = (body: unknown, extra: object = {}) => ({ ...(body as object), status: 'pending', reason: null, job_id: null, created_at: '2026-11-18T10:00:00Z', ...extra })
function send(text = 'Shorter') {
  fireEvent.change(screen.getByLabelText('Tell classbeat what to change'), { target: { value: text } })
  fireEvent.submit(screen.getByTestId('message-box'))
}
const answer = (give: () => void) =>
  act(async () => {
    give()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
async function ready() {
  await screen.findByTestId('class-step')
  await waitFor(() => {
    expect(bar()).toBeEnabled()
  })
}
const inStep = (name: string) => within(screen.getByTestId('class-step')).getByRole('button', { name })

describe('a message the instructor has sent', () => {
  it('holds the approval from the press of Send, in the bar and in an open sheet, until a read after it has answered', async () => {
    const posted = held()
    const { api, messages } = setup({ [`POST ${PENDING}`]: posted.route })
    renderAt(PAGE)
    await opened()
    send()
    expect(inSheet()).toBeDisabled()
    expect(sheet()).toHaveTextContent('Your message is being sent…')
    fireEvent.click(inSheet())
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Cancel' }))
    expect(bar()).toBeDisabled()
    expect(wait()).toBe('sending')
    await waitFor(() => {
      expect(posted.calls).toHaveLength(1)
    })
    const sent = api.to('POST', PENDING)[0]!.body
    messages.push(storedMessage(sent))
    await answer(() => { posted.calls[0]!(json(storedMessage(sent), 201)) })
    expect(wait()).toBe('message')
    expect(approvals(api)).toHaveLength(0)
  })

  it('that was stored holds it while the stored messages cannot be read, however many reads worked before', async () => {
    let broken = false
    const { api, messages } = setup({ [`GET ${PENDING}`]: () => (broken ? reason(500, 'internal') : json({ messages })) })
    renderAt(PAGE)
    await opened()
    broken = true
    send()
    await waitFor(() => {
      expect(sheet()).toHaveTextContent('We could not check for messages not sent yet.')
    })
    expect(inSheet()).toBeDisabled()
    fireEvent.click(inSheet())
    broken = false
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(wait()).toBe('message')
    })
    expect(approvals(api)).toHaveLength(0)
  })

  it('that was stored holds an open sheet until the read after it answers, whichever answer comes first', async () => {
    const reads = held()
    const { api, messages } = setup({ [`GET ${PENDING}`]: reads.route })
    renderAt(PAGE)
    await waitFor(() => {
      expect(reads.calls.length).toBeGreaterThan(0)
    })
    await answer(() => { reads.calls.forEach((give) => { give(json({ messages: [] })) }) })
    await opened()
    const first = reads.calls.length
    // A read that was asked for before the message, and is slow.
    fireEvent.click(screen.getByRole('button', { name: /^Swap Hills/, hidden: true }))
    await waitFor(() => {
      expect(reads.calls.length).toBeGreaterThan(first)
    })
    const before = reads.calls.length
    send()
    await waitFor(() => {
      expect(reads.calls.length).toBeGreaterThan(before)
    })
    await answer(() => { reads.calls.slice(0, before).forEach((give) => { give(json({ messages: [] })) }) })
    expect(within(screen.getByTestId('class-step')).getByRole('button', { hidden: true })).toBeDisabled()
    expect(wait()).toBe('checking')
    await answer(() => { reads.calls.slice(before).forEach((give) => { give(json({ messages })) }) })
    expect(wait()).toBe('message')
    expect(approvals(api)).toHaveLength(0)
  })

  it('that the server refused holds nothing', async () => {
    const { api } = setup({ [`POST ${PENDING}`]: () => reason(409, 'pending_full') })
    renderAt(PAGE)
    await ready()
    const reads = api.to('GET', PENDING).length
    send()
    await screen.findByText(/holds as many messages as it can/)
    expect(bar()).toBeEnabled()
    expect(api.to('GET', PENDING)).toHaveLength(reads)
  })

  it('refused because another waits (another tab’s) is read, and holds it', async () => {
    const { messages } = setup({ [`POST ${PENDING}`]: () => reason(409, 'message_pending') })
    renderAt(PAGE)
    await ready()
    messages.push(storedMessage({ message_id: 'd1111111-1111-4111-8111-111111111111', body: 'From another tab' }))
    send()
    await waitFor(() => {
      expect(wait()).toBe('message')
    })
  })

  describe('with a lost answer that a read after it does not find', () => {
    /** The first send is lost; the ones after it answer as `later` does. */
    async function lost(later: (body: unknown) => unknown = () => reason(502, 'bad_gateway')) {
      let tries = 0
      const world = setup({ [`POST ${PENDING}`]: (body: unknown) => (++tries === 1 ? reason(502, 'bad_gateway') : later(body)) })
      renderAt(PAGE)
      await ready()
      send()
      await waitFor(() => {
        expect(wait()).toBe('notFound')
      })
      return { ...world, sent: () => world.api.to('POST', PENDING).map((c) => c.body) }
    }

    it('says so and holds the approval, through every further read, until the user chooses', async () => {
      const { api, sent } = await lost()
      expect(bar()).toBeDisabled()
      expect(bar()).toHaveAccessibleDescription('We did not find your message. Send it again, or go on without it.')
      // At 320 x 568 the choice, the button and the box's error filled the bar (#1688): the choice says it.
      expect(within(screen.getByTestId('message-box')).queryByRole('alert')).toBeNull()
      // A swap that is refused reads the class and the messages again; that chooses nothing.
      const reads = api.to('GET', PENDING).length
      fireEvent.click(screen.getByRole('button', { name: /^Swap Hills/ }))
      await waitFor(() => {
        expect(api.to('GET', PENDING).length).toBeGreaterThan(reads)
      })
      await answer(() => undefined)
      expect(wait()).toBe('notFound')
      expect(sent()).toHaveLength(1)
      expect(approvals(api)).toHaveLength(0)
    })

    it('goes on without it when the user says so', async () => {
      const { api, sent } = await lost()
      fireEvent.click(inStep('Go on without it'))
      expect(bar()).toBeEnabled()
      expect(sent()).toHaveLength(1)
      expect(approvals(api)).toHaveLength(0)
      // What was typed is still the user's.
      expect(screen.getByLabelText('Tell classbeat what to change')).toHaveValue('Shorter')
    })

    it('sends the same message again, under its id, when the user says so, and empties the box', async () => {
      const { messages, sent } = await lost((body) => {
        messages.push(storedMessage(body))
        return json(storedMessage(body), 201)
      })
      fireEvent.click(inStep('Send it again'))
      await waitFor(() => {
        expect(wait()).toBe('message')
      })
      expect(sent()).toHaveLength(2)
      expect(sent()[1]).toEqual(sent()[0])
      expect(screen.getByLabelText('Tell classbeat what to change')).toHaveValue('')
    })

    it('holds the approval when the message turns up after the user went on', async () => {
      const { messages, sent } = await lost()
      fireEvent.click(inStep('Go on without it'))
      messages.push(storedMessage(sent()[0]))
      fireEvent.click(screen.getByRole('button', { name: /^Swap Hills/ }))
      await waitFor(() => {
        expect(wait()).toBe('message')
      })
    })

    it('offers both in the open sheet, and keeps the focus in it', async () => {
      const posted = held()
      setup({ [`POST ${PENDING}`]: posted.route })
      renderAt(PAGE)
      await opened()
      send()
      await waitFor(() => {
        expect(posted.calls).toHaveLength(1)
      })
      await answer(() => { posted.calls[0]!(reason(502, 'bad_gateway')) })
      expect(inSheet()).toBeDisabled()
      expect(within(sheet()).getByRole('button', { name: 'Send it again' })).toBeInTheDocument()
      const without = within(sheet()).getByRole('button', { name: 'Go on without it' })
      without.focus()
      fireEvent.click(without)
      await waitFor(() => {
        expect(sheet()).toHaveFocus()
      })
      expect(inSheet()).toBeEnabled()
    })
  })

  it('with a lost answer keeps saying that it may be stored while the reads after it fail', async () => {
    let broken = false
    const { api, messages } = setup({
      [`POST ${PENDING}`]: () => { broken = true; return reason(502, 'bad_gateway') },
      [`GET ${PENDING}`]: () => (broken ? reason(500, 'internal') : json({ messages })),
    })
    renderAt(PAGE)
    await opened()
    send()
    await waitFor(() => {
      expect(sheet()).toHaveTextContent('Your message may have been sent. We could not check yet.')
    })
    const check = () => within(sheet()).getByRole('button', { name: 'Check again' })
    const reads = api.to('GET', PENDING).length
    fireEvent.click(check())
    await waitFor(() => {
      expect(api.to('GET', PENDING).length).toBeGreaterThan(reads)
    })
    await answer(() => undefined)
    expect(wait()).toBe('unsure')
    broken = false
    fireEvent.click(check())
    await waitFor(() => {
      expect(wait()).toBe('notFound')
    })
    expect(inSheet()).toBeDisabled()
  })

  it('with a lost answer that was stored all the same is found by the read after it', async () => {
    const { messages } = setup({
      [`POST ${PENDING}`]: (body: unknown) => {
        messages.push(storedMessage(body))
        return reason(500, 'internal')
      },
    })
    renderAt(PAGE)
    await ready()
    send()
    await waitFor(() => {
      expect(wait()).toBe('message')
    })
  })

  it('refused on a second try does not settle the first, which may be stored', async () => {
    let tries = 0
    setup({ [`POST ${PENDING}`]: () => (++tries === 1 ? reason(502, 'bad_gateway') : reason(429, 'rate_limited')) })
    renderAt(PAGE)
    await ready()
    send()
    await waitFor(() => {
      expect(wait()).toBe('notFound')
    })
    send()
    await waitFor(() => {
      expect(tries).toBe(2)
    })
    await answer(() => undefined)
    expect(wait()).toBe('notFound')
  })

  it('that was submitted holds the old list until the class is read again, also when the messages answer first', async () => {
    const id = 'd1111111-1111-4111-8111-111111111111'
    const classes = held()
    let hold = false
    const { api, now, messages } = setup({
      [`POST ${PENDING}/${id}/submit`]: () => {
        hold = true
        messages.splice(0, 1, storedMessage({ message_id: id, body: 'Shorter' }, { status: 'submitted', job_id: JOB2 }))
        return json(messages[0], 201)
      },
    })
    messages.push(storedMessage({ message_id: id, body: 'Shorter' }))
    const real = globalThis.fetch
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) => (hold && input === CLASS_PATH ? classes.route() : real(input, init)))
    renderAt(PAGE)
    await waitFor(() => {
      expect(classes.calls.length).toBeGreaterThan(0)
    })
    await answer(() => undefined)
    // The messages say that nothing is pending; the class still shows the list the message has replaced.
    expect(api.to('GET', PENDING).length).toBeGreaterThan(1)
    expect(wait()).toBe('rereading')
    expect(bar()).toBeDisabled()
    hold = false
    now.cls = waiting(LIST2, HASH2, JOB2)
    const body = await (await real(CLASS_PATH)).json() as object
    await answer(() => { classes.calls.forEach((give) => { give(json(body)) }) })
    await ready()
  })
})

describe('an approval that was not taken', () => {
  it('reads the class again by itself, so a list another tab replaced is not offered again', async () => {
    const { api, now } = setup({ [`POST ${APPROVE}`]: () => reason(409, 'superseded') })
    renderAt(PAGE)
    await opened()
    now.cls = waiting(LIST2, HASH2, JOB2)
    fireEvent.click(inSheet())
    await waitFor(() => {
      expect(sheet()).toHaveTextContent('The class has changed since you opened this.')
    })
    expect(approvals(api)).toHaveLength(1)
  })

  it.each([
    ['refused', () => reason(409, 'superseded')],
    ['lost', () => reason(502, 'bad_gateway')],
  ])('%s, with a class that cannot be read after it, waits with a retry', async (_, given) => {
    const { api, now } = setup({ [`POST ${APPROVE}`]: given })
    renderAt(PAGE)
    await opened()
    now.broken = true
    fireEvent.click(inSheet())
    // The open sheet says that the read failed, with the retry, and no longer that it is being read.
    const retry = await within(sheet()).findByRole('button', { name: 'Try again' })
    expect(sheet()).toHaveTextContent('could not be loaded')
    expect(sheet()).not.toHaveTextContent('Reading the class again…')
    expect(inSheet()).toBeDisabled()
    const reads = api.to('GET', CLASS_PATH).length
    fireEvent.click(retry)
    await waitFor(() => {
      expect(api.to('GET', CLASS_PATH).length).toBeGreaterThan(reads)
    })
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Cancel' }))
    // It did not go through, so the page does not say that it did.
    expect(await within(screen.getByTestId('class-step')).findByText(/could not be loaded/)).toBeInTheDocument()
    expect(screen.queryByText(/Your request went through/)).toBeNull()
    expect(bar()).toBeDisabled()
    now.broken = false
    fireEvent.click(inStep('Try again'))
    await waitFor(() => {
      expect(bar()).toBeEnabled()
    })
    expect(approvals(api)).toHaveLength(1)
  })
})

describe('an approval whose answer is late', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('holds only its own list, is never sent twice, and never closes the sheet of a newer list', async () => {
    const posted = held()
    const { api, now } = setup({ [`POST ${APPROVE}`]: posted.route, [`POST /api/jobs/${JOB2}/approve`]: () => json(jobBody('running', { id: JOB2, kind: 'design_with_songs' })) })
    renderAt(PAGE)
    await settle()
    fireEvent.click(bar())
    await pass(600)
    fireEvent.click(inSheet())
    await settle()
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Cancel' }))
    expect(wait()).toBe('approving')
    const reads = api.to('GET', CLASS_PATH).length
    // The page asks what became of it by itself, and the class still shows the same list.
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(api.to('GET', CLASS_PATH)).toHaveLength(reads + 1)
    expect(bar()).toBeDisabled()
    now.cls = waiting(LIST2, HASH2, JOB2)
    fireEvent.click(inStep('Read the class again'))
    await settle()
    expect(bar()).toBeEnabled()
    fireEvent.click(bar())
    await pass(600)
    await act(async () => {
      posted.calls[0]!(json(jobBody('running', { kind: 'design_with_songs' })))
      await vi.advanceTimersByTimeAsync(20)
    })
    await settle()
    expect(inSheet()).toBeEnabled()
    fireEvent.click(inSheet())
    await settle()
    expect(approvals(api)).toHaveLength(1)
    expect(api.to('POST', `/api/jobs/${JOB2}/approve`).map((c) => c.body)).toEqual([{ revision_id: LIST2, content_hash: HASH2, save: true }])
  })

  it('a send with no answer at all ends at the deadline and says it may be stored', async () => {
    setup({ [`POST ${PENDING}`]: held().route })
    renderAt(PAGE)
    await settle()
    send()
    expect(wait()).toBe('sending')
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(wait()).toBe('notFound')
    fireEvent.click(inStep('Go on without it'))
    expect(bar()).toBeEnabled()
  })
})

describe('a swap on its way', () => {
  it('holds the approval from its press, and its refusal does until the class is read again', async () => {
    const posted = held()
    const { api } = setup({ [`POST ${CLASS_PATH}/swap-songs`]: posted.route })
    renderAt(PAGE)
    await ready()
    const reads = api.to('GET', CLASS_PATH).length
    fireEvent.click(screen.getByRole('button', { name: /^Swap Hills/ }))
    expect(bar()).toBeDisabled()
    expect(wait()).toBe('swapping')
    await waitFor(() => {
      expect(posted.calls).toHaveLength(1)
    })
    await answer(() => { posted.calls[0]!(reason(409, 'revision_limit')) })
    await ready()
    expect(api.to('GET', CLASS_PATH)).toHaveLength(reads + 1)
  })
})

describe('“Not as asked” in the sheet', () => {
  const OFF = { path: 'shape.2', origin: 'not_as_asked', reason_code: 'shape_off', value: { kind: 'efforts', count: { min: 7, max: 7 } }, found: 5 }
  const SKETCH2 = 'a8888888-8888-4888-8888-888888888888'
  const LINE = 'Section 3: you asked for 7 efforts; this version has 5'
  const current = (body: unknown) => ({
    [`GET ${CLASS_PATH}/revisions`]: { revisions: [summaryBody(SKETCH2, 2, { origin: 'sketch' }), summaryBody(REV1, 1, { origin: 'sketch', is_current: false })] },
    [`GET ${CLASS_PATH}/revisions/${SKETCH2}`]: body,
    [`GET ${CLASS_PATH}/revisions/${LIST_ID}`]: listBody(),
  })
  const sketch = revisionBody(SKETCH2, 2, CONTENT, { origin: 'sketch', provenance: { origin: 'sketch', interpretation: [OFF] } })
  const cls = { ...waiting(LIST_ID, HASH, JOB_ID), current_revision_id: SKETCH2, current_revision_number: 2 }

  it('is the current sketch’s, also while an older version is on the page', async () => {
    const { now } = setup(current(sketch))
    now.cls = cls
    renderAt(PAGE)
    await ready()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More' }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Versions' }))
    fireEvent.click((await screen.findAllByRole('button', { name: /^(View|Show)/ })).at(-1)!)
    await screen.findByTestId('not-current')
    await opened()
    expect(sheet()).toHaveTextContent(LINE)
  })

  it('says that it could not be checked when the sketch cannot be read, and has it after a retry', async () => {
    let broken = true
    const { now } = setup(current(() => (broken ? reason(500, 'internal') : json(sketch))))
    now.cls = cls
    renderAt(PAGE)
    await opened()
    expect(sheet()).toHaveTextContent('We could not check what is not as you asked.')
    expect(sheet()).not.toHaveTextContent(LINE)
    broken = false
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(sheet()).toHaveTextContent(LINE)
    })
    expect(sheet()).not.toHaveTextContent('We could not check')
  })

  it('says that it is not read yet while the sketch is on its way', async () => {
    const { now } = setup(current(held().route))
    now.cls = cls
    renderAt(PAGE)
    await opened()
    expect(sheet()).toHaveTextContent('What is not as you asked has not been read yet.')
  })
})
