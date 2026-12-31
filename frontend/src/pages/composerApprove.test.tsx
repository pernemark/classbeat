import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Toaster } from '../components/ui/toast'
import { CLASS_PATH, CONTENT, MOWL_CONNECTION, REV1, revisionBody, summaryBody } from '../test/classFixtures'
import { json, reason } from '../test/fakeApi'
import { JOB_ID, jobBody } from '../test/jobFixtures'
import { APPROVE, DRAFT_ID, HASH2, JOB2, LIST2, NAME, OK, PAGE, PENDING, approvals, bar, inSheet, opened, setup, sheet, waiting } from '../test/composerApproval'
import { setWidth } from '../test/layout'
import { renderAt } from '../test/render'
import { HASH, LIST_ID, SPOTIFY_ID } from '../test/songFixtures'

// The next step of a composer class and the approval sheet (issue #1656, ADR 0043 section 3).

describe('the approval sheet', () => {
  it('writes nothing from the bar, also with a double click, and nothing from a cancelled sheet', async () => {
    const { api } = setup()
    renderAt(PAGE)
    await screen.findByTestId('class-step')
    await waitFor(() => {
      expect(bar()).toBeEnabled()
    })
    fireEvent.click(bar())
    // The second half of a double click or tap lands on the button that is now under the pointer.
    fireEvent.click(inSheet())
    expect(inSheet()).toBeDisabled()
    await waitFor(() => {
      expect(inSheet()).toBeEnabled()
    })
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  })

  it('approves the list and hash it shows, once for a double press, and not again while the page still shows that list', async () => {
    const { api } = setup()
    renderAt(PAGE)
    await opened()
    const button = inSheet()
    act(() => {
      // Two presses in one frame: the button is not disabled between them.
      button.click()
      button.click()
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(approvals(api).map((c) => c.body)).toEqual([{ revision_id: LIST_ID, content_hash: HASH, save: true }])
    // The reads still answer with the waiting list: it cannot be approved a second time.
    expect(bar()).toBeDisabled()
    expect(screen.getByTestId('step-wait')).toHaveAttribute('data-wait', 'accepted')
    expect(approvals(api)).toHaveLength(1)
  })

  it('cannot approve while a message sent meanwhile is pending', async () => {
    const { api, messages } = setup()
    renderAt(PAGE)
    await opened()
    fireEvent.change(screen.getByLabelText('Tell classbeat what to change'), { target: { value: 'Shorter' } })
    fireEvent.submit(screen.getByTestId('message-box'))
    await waitFor(() => {
      expect(sheet()).toHaveTextContent('Approve waits until your message has been sent.')
    })
    expect(inSheet()).toBeDisabled()
    expect(messages).toHaveLength(1)
    // The page says it in one line, not once for the button and once for the message box.
    expect(within(screen.getByTestId('class-step')).getByTestId('step-wait')).toBeInTheDocument()
    expect(screen.queryByText('Your last message is still waiting to be sent.')).toBeNull()
    fireEvent.click(inSheet())
    expect(approvals(api)).toHaveLength(0)
  })

  it('cannot approve the list a swap replaced, and shows that the class changed when the new one is in', async () => {
    const { api, now } = setup()
    renderAt(PAGE)
    await opened()
    const old = inSheet()
    fireEvent.click(screen.getByRole('button', { name: /^Swap Hills/, hidden: true }))
    now.cls = waiting(LIST2, HASH2, JOB2)
    await waitFor(() => {
      expect(sheet()).toHaveTextContent('The class has changed since you opened this.')
    })
    // There is nothing to approve with in it, and the button it had is gone.
    expect(within(sheet()).queryByRole('button', { name: NAME })).toBeNull()
    fireEvent.click(old)
    expect(api.calls.filter((c) => c.path.endsWith('/approve'))).toHaveLength(0)
    // Opened again it is for the new list.
    fireEvent.click(within(sheet()).getAllByRole('button', { name: 'Close' })[0]!)
    await opened()
    fireEvent.click(inSheet())
    await waitFor(() => {
      expect(api.to('POST', `/api/jobs/${JOB2}/approve`).map((c) => c.body)).toEqual([{ revision_id: LIST2, content_hash: HASH2, save: true }])
    })
  })

  it('shows a refusal in the sheet, and in the bar when the sheet was closed before it came', async () => {
    let answer: (value: Response) => void = () => undefined
    const { api } = setup({ [`POST ${APPROVE}`]: () => new Promise<Response>((resolve) => { answer = resolve }) })
    renderAt(PAGE)
    await opened()
    fireEvent.click(inSheet())
    await waitFor(() => {
      expect(approvals(api)).toHaveLength(1)
    })
    expect(inSheet()).toBeDisabled()
    fireEvent.keyDown(sheet(), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(bar()).toBeDisabled()
    await act(async () => {
      answer(reason(409, 'superseded'))
      await Promise.resolve()
    })
    const said = 'A newer list of songs has replaced these, so they cannot be approved any more.'
    expect(await within(screen.getByTestId('class-step')).findByText(said)).toBeInTheDocument()
    // Opened again, the old answer is gone.
    await opened()
    expect(screen.queryByText(said)).toBeNull()
    fireEvent.click(inSheet())
    await waitFor(() => {
      expect(approvals(api)).toHaveLength(2)
    })
    await act(async () => {
      answer(reason(409, 'superseded'))
      await Promise.resolve()
    })
    expect(await within(sheet()).findByText(said)).toBeInTheDocument()
  })

  it('takes the focus itself, keeps Tab inside, closes with Escape and gives the focus back', async () => {
    const user = userEvent.setup()
    const { api } = setup()
    renderAt(PAGE)
    await screen.findByTestId('class-step')
    await waitFor(() => {
      expect(bar()).toBeEnabled()
    })
    bar().focus()
    await user.keyboard('{Enter}')
    expect(sheet()).toHaveFocus()
    expect(within(sheet()).getByRole('heading', { name: NAME })).toBeInTheDocument()
    // A held Enter key goes to the sheet, which does nothing with it.
    await waitFor(() => {
      expect(inSheet()).toBeEnabled()
    })
    await user.keyboard('{Enter}')
    for (let i = 0; i < 5; i += 1) {
      await user.tab()
      expect(sheet().contains(document.activeElement)).toBe(true)
    }
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(bar()).toHaveFocus()
    expect(approvals(api)).toHaveLength(0)
  })

  it('keeps the focus on the page when the button that opened it waits after the approval', async () => {
    setup()
    renderAt(PAGE)
    await opened()
    fireEvent.click(inSheet())
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(document.getElementById('main-content')).toHaveFocus()
  })
})

describe('an accepted approval whose new state the page cannot read', () => {
  const RUNNING = { open_job_id: JOB_ID, open_job: { id: JOB_ID, kind: 'design_with_songs', state: 'running' }, songs: { ...waiting().songs, state: 'approved' } }

  it('says so in the bar, once, with a retry that brings the new state', async () => {
    const { api, now } = setup({ [`GET /api/jobs/${JOB_ID}`]: jobBody('running', { kind: 'design_with_songs' }), [`GET /api/jobs/${JOB_ID}/events`]: () => reason(500, 'internal') })
    renderAt(PAGE)
    await opened()
    now.broken = true
    fireEvent.click(inSheet())
    const said = await screen.findByText('Your request went through, but the page could not be updated.')
    expect(screen.getByTestId('class-step')).toContainElement(said)
    expect(screen.getAllByTestId('read-failed')).toHaveLength(1)
    expect(bar()).toBeDisabled()
    now.broken = false
    now.cls = RUNNING
    fireEvent.click(within(screen.getByTestId('class-step')).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Creating your playlist and saving…')).toBeInTheDocument()
    expect(screen.queryByTestId('class-step')).toBeNull()
    expect(screen.queryByTestId('read-failed')).toBeNull()
    expect(approvals(api)).toHaveLength(1)
  })

  it('offers another read when the answer still shows the old list', async () => {
    const { api, now } = setup({ [`GET /api/jobs/${JOB_ID}`]: jobBody('running', { kind: 'design_with_songs' }), [`GET /api/jobs/${JOB_ID}/events`]: () => reason(500, 'internal') })
    renderAt(PAGE)
    await opened()
    fireEvent.click(inSheet())
    const again = await within(await screen.findByTestId('class-step')).findByRole('button', { name: 'Read the class again' })
    expect(bar()).toBeDisabled()
    now.cls = RUNNING
    fireEvent.click(again)
    await waitFor(() => {
      expect(screen.queryByTestId('class-step')).toBeNull()
    })
    expect(approvals(api)).toHaveLength(1)
  })
})

describe('where the one next step is', () => {
  it('is in the bottom bar with the message box on a phone, and the tab bar is not there', async () => {
    setWidth(390)
    setup()
    renderAt(PAGE)
    const step = await screen.findByTestId('class-step')
    expect(screen.getAllByRole('button', { name: NAME })).toHaveLength(1)
    expect(screen.getByTestId('class-bar')).toContainElement(step)
    expect(screen.getByTestId('class-bar')).toContainElement(screen.getByTestId('message-box'))
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull()
    expect(screen.getByRole('link', { name: 'My classes' })).toHaveAttribute('href', '/en/classes')
  })

  it('is in the title line on a wide screen, before the class’s chart', async () => {
    setWidth(1280)
    setup()
    renderAt(PAGE)
    const step = await screen.findByTestId('class-step')
    expect(screen.getAllByRole('button', { name: NAME })).toHaveLength(1)
    expect(screen.getByTestId('class-bar')).not.toContainElement(step)
    expect(screen.getByTestId('cw-class')).toContainElement(step)
    expect(step.compareDocumentPosition(screen.getByTestId('profile')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })

  it('gives the tab bar back on the next page', async () => {
    setWidth(390)
    setup({ 'GET /api/classes': { classes: [] } })
    renderAt(PAGE)
    // Until the class is read the tab bar is there, with a link of the same name that goes away with it.
    await screen.findByTestId('class-step')
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: 'My classes' }))
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })

  it('keeps the tab bar on a class page without the composer', async () => {
    setWidth(390)
    const { now } = setup()
    now.cls = { composer: false, songs: undefined }
    renderAt(PAGE)
    await screen.findByTestId('profile')
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    expect(screen.queryByTestId('class-bar')).toBeNull()
  })
})

describe('Save from the bar', () => {
  const draft = (saved: object) => ({
    current_revision_id: DRAFT_ID,
    current_revision_number: 2,
    saved: { count: 0, latest_revision_number: null, latest_saved_at: null, latest_up_to_date: null, ...saved },
  })
  const routes = {
    [`GET ${CLASS_PATH}/revisions`]: { revisions: [summaryBody(DRAFT_ID, 2, { origin: 'revise_draft' }), summaryBody(REV1, 1, { origin: 'sketch', is_current: false })] },
    [`GET ${CLASS_PATH}/revisions/${DRAFT_ID}`]: revisionBody(DRAFT_ID, 2, CONTENT, { origin: 'revise_draft', provenance: { origin: 'revise_draft' } }),
  }
  it.each([
    ['Save to MOWL', {}],
    ['Update workout', { count: 1, latest_revision_number: 1, latest_saved_at: '2026-11-18T10:00:00Z', latest_up_to_date: false, latest_saved_workout_id: 'w1' }],
  ])('%s opens today’s confirmation, focused, and writes nothing', async (name, saved) => {
    const { api, now } = setup(routes)
    now.cls = draft(saved)
    renderAt(PAGE)
    fireEvent.click(within(await screen.findByTestId('class-step')).getByRole('button', { name }))
    expect(screen.getByRole('group', { name: 'Confirm' })).toHaveFocus()
    expect(screen.queryByTestId('class-step')).toBeNull()
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  })

  it('names the paused composer in the bar of a waiting list', async () => {
    setup({ 'GET /api/connections': { connections: [], composer_flow: false } })
    renderAt(PAGE)
    expect(within(await screen.findByTestId('class-step')).getByRole('button')).toBeDisabled()
    expect(bar()).toHaveAccessibleDescription('Paused here for now.')
  })
})

// The operator has the composer on, but the user's plan has lost the sketch's coverage (#1683, ADR 0038 amendment of
// 2026-11-24, decision 3): the class in progress goes on, and only new chat messages wait.
describe('a class whose plan has lost the composer’s coverage', () => {
  const LOST = { 'GET /api/connections': { connections: [{ id: MOWL_CONNECTION, provider: 'mowl', ...OK }, { id: SPOTIFY_ID, provider: 'spotify', ...OK }], composer_flow: false, composer_on: true } }
  const why = /New changes in the chat and song swaps are paused for your plan right now/

  it('approves the waiting list, and says why no message can be sent', async () => {
    const { api } = setup(LOST)
    renderAt(PAGE)
    await opened()
    fireEvent.click(inSheet())
    await waitFor(() => {
      expect(approvals(api).map((c) => c.body)).toEqual([{ revision_id: LIST_ID, content_hash: HASH, save: true }])
    })
    expect(within(screen.getByTestId('message-box')).getByText(why)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Tell classbeat what to change'), { target: { value: 'Shorter' } })
    fireEvent.submit(screen.getByTestId('message-box'))
    expect(api.to('POST', PENDING)).toHaveLength(0)
    expect(screen.queryByText(/The composer is paused here right now/)).toBeNull()
  })

  const id = '12121212-1212-4212-8212-121212121212'
  const one = { message_id: id, body: 'Make it 40 minutes', status: 'pending', reason: null, job_id: null, created_at: '2026-11-18T10:00:00Z' }

  it('keeps the message that was pending already, says so, and approves the list without it', async () => {
    const { api, messages } = setup(LOST)
    messages.push(one)
    renderAt(PAGE)
    await opened()
    expect(within(screen.getByTestId('pending-message')).getByText(/It waits, and is sent when changes work for your plan again/)).toBeInTheDocument()
    expect(within(sheet()).getByTestId('unsent-wish')).toHaveTextContent('Your last message is not in this class yet')
    expect(within(screen.getByTestId('message-box')).getByText(why)).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/Open the class again to send it|as soon as classbeat has finished/)
    fireEvent.click(inSheet())
    await waitFor(() => {
      expect(approvals(api)).toHaveLength(1)
    })
    expect(api.to('POST', `${PENDING}/${id}/submit`)).toHaveLength(0)
  })

  it('sends it once the coverage is back', async () => {
    const { api, messages } = setup({ [`POST ${PENDING}/${id}/submit`]: () => reason(409, 'revision_limit') })
    messages.push(one)
    renderAt(PAGE)
    await waitFor(() => {
      expect(api.to('POST', `${PENDING}/${id}/submit`)).toHaveLength(1)
    })
  })

  it('offers no swap: that would replace the list too', async () => {
    setup(LOST)
    renderAt(PAGE)
    await opened()
    expect(screen.queryAllByRole('button', { name: /^Swap /, hidden: true })).toHaveLength(0)
  })

  it('says why when the server refuses a swap for it', async () => {
    setup({ [`POST ${CLASS_PATH}/swap-songs`]: () => reason(409, 'soundless_not_evaluated') })
    renderAt(PAGE)
    fireEvent.click((await screen.findAllByRole('button', { name: /^Swap / }))[0]!)
    expect(await screen.findByText(why)).toBeInTheDocument()
  })

  it('saves by itself what phase 2 stored for the approval', async () => {
    const { api, now } = setup({
      ...LOST,
      [`GET ${CLASS_PATH}/revisions`]: { revisions: [summaryBody(DRAFT_ID, 2, { origin: 'design_with_songs' }), summaryBody(REV1, 1, { origin: 'sketch', is_current: false })] },
      [`GET ${CLASS_PATH}/revisions/${DRAFT_ID}`]: revisionBody(DRAFT_ID, 2, CONTENT, { origin: 'design_with_songs' }),
      'POST /api/jobs': () => json(jobBody('queued', { kind: 'save_workout', id: JOB2 }), 201),
    })
    now.cls = { current_revision_id: DRAFT_ID, current_revision_number: 2, save_pending: { revision_id: DRAFT_ID, content_hash: HASH, job_id: JOB_ID } }
    renderAt(PAGE)
    await waitFor(() => {
      expect(api.to('POST', '/api/jobs')).toHaveLength(1)
    })
    expect(api.to('POST', '/api/jobs')[0]!.body).toMatchObject({ kind: 'save_workout', input: { revision_id: DRAFT_ID, content_hash: HASH, save_pending_job_id: JOB_ID } })
  })

  it.each([['lost', LOST], ['back', {}]])('says in the past why an earlier message was refused, with the coverage %s', async (_, routes) => {
    const { messages } = setup(routes)
    messages.push({ ...one, status: 'failed', reason: 'soundless_not_evaluated' })
    renderAt(PAGE)
    expect(await screen.findByText(/This message was not sent\. Changes were paused for your plan at the time\./)).toBeInTheDocument()
  })
})

it('keeps the toasts above the bar', () => {
  render(<Toaster />)
  expect(screen.getByRole('status').className).toContain('var(--cb-foot-h)')
})
