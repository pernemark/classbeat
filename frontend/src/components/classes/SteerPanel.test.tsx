import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '../../i18n/I18n'
import { CLASS_PATH } from '../../test/classFixtures'
import { fakeApi, json, reason } from '../../test/fakeApi'
import { CLASS_ID, SESSION_ROUTES } from '../../test/jobFixtures'
import { SteerPanel } from './SteerPanel'

// "Steer the design" (#1579): queue a change while the first version is made. It is stored as a
// pending message; the class page submits it after version 1 (useSubmitPending).

const PENDING = `${CLASS_PATH}/pending-messages`
const ID = 'd1111111-1111-4111-8111-111111111111'
const stored = (status: string, extra: Record<string, unknown> = {}) => ({
  message_id: ID,
  body: 'Longer warm-up',
  status,
  reason: null,
  job_id: null,
  created_at: '2026-11-28T10:00:00Z',
  ...extra,
})

function setup(messages: unknown[] = [], over: Record<string, unknown> = {}, flag: boolean | object = true) {
  let list = messages
  const api = fakeApi({
    ...SESSION_ROUTES,
    'GET /api/connections': typeof flag === 'boolean' ? { connections: [], composer_flow: flag } : flag,
    [`GET ${PENDING}`]: () => json({ messages: list }),
    [`POST ${PENDING}`]: (body) => {
      const sent = body as { message_id: string; body: string }
      list = [stored('pending', { message_id: sent.message_id, body: sent.body })]
      return json(list[0])
    },
    ...over,
  })
  render(
    <I18nProvider initial="en">
      <SteerPanel classId={CLASS_ID} version={0} />
    </I18nProvider>,
  )
  return api
}
const box = () => screen.findByLabelText('Your change')

describe('the Steer the design panel', () => {
  // #1581 review: with the flag off the pending list answers 409 `feature_off`, which the browser logs
  // as a console error on the running class page. The list is read only once the flag is known on.
  it.each([
    ['off for this account', false],
    ['still loading', () => new Promise(() => undefined)],
    ['unreadable', () => reason(503, 'unavailable')],
  ] as const)('is not shown and reads no pending message while the composer flag is %s', async (_why, flag) => {
    const api = setup([], {}, flag)
    await waitFor(() => {
      expect(api.to('GET', '/api/connections').length).toBeGreaterThan(0)
    })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(screen.queryByTestId('steer-panel')).toBeNull()
    expect(api.calls.filter((c) => c.path.startsWith(PENDING))).toHaveLength(0)
  })

  it('reads the pending messages once the flag is known to be on', async () => {
    const api = setup()
    await box()
    // The box is on the page before the effect that reads the list has run.
    await waitFor(() => {
      expect(api.to('GET', PENDING)).toHaveLength(1)
    })
  })

  it('fills the box from the quick changes, one after another', async () => {
    setup()
    const text = await box()
    fireEvent.click(screen.getByRole('button', { name: 'Longer warm-up' }))
    expect(text).toHaveValue('Longer warm-up')
    fireEvent.click(screen.getByRole('button', { name: 'More climbing' }))
    expect(text).toHaveValue('Longer warm-up. More climbing')
  })

  it('does not offer Add change for an empty box', async () => {
    setup()
    await box()
    expect(screen.getByRole('button', { name: 'Add change' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Your change'), { target: { value: '   ' } })
    expect(screen.getByRole('button', { name: 'Add change' })).toBeDisabled()
  })

  it('stores the change as a pending message with its own id, empties the box and then waits for the next', async () => {
    const api = setup()
    fireEvent.change(await box(), { target: { value: '  Make the last bursts all-out  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add change' }))
    expect(await screen.findByText('Waiting for the first version')).toBeInTheDocument()
    const posts = api.to('POST', PENDING)
    expect(posts).toHaveLength(1)
    expect(posts[0]!.body).toMatchObject({ body: 'Make the last bursts all-out' })
    expect((posts[0]!.body as { message_id: string }).message_id).toMatch(/^[0-9a-f-]{36}$/)
    expect(screen.getByText('Make the last bursts all-out')).toBeInTheDocument()
    // One change can wait at a time: no box, only the notice.
    expect(screen.queryByLabelText('Your change')).toBeNull()
    expect(screen.getByText(/One change can wait at a time/)).toBeInTheDocument()
  })

  it('empties the box once the change is stored, so the next one starts blank', async () => {
    // The stored change has already started, so the box is shown again at once.
    setup([], {
      [`POST ${PENDING}`]: () => json(stored('submitted')),
      [`GET ${PENDING}`]: () => json({ messages: [stored('submitted')] }),
    })
    fireEvent.change(await box(), { target: { value: 'Easier start' } })
    expect(screen.getByLabelText('Your change')).toHaveValue('Easier start')
    fireEvent.click(screen.getByRole('button', { name: 'Add change' }))
    await waitFor(() => {
      expect(screen.getByLabelText('Your change')).toHaveValue('')
    })
  })

  it('keeps the text and says why when the change is refused', async () => {
    setup([], { [`POST ${PENDING}`]: () => reason(409, 'pending_full') })
    fireEvent.change(await box(), { target: { value: 'More climbing' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add change' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByLabelText('Your change')).toHaveValue('More climbing')
  })

  it('shows a change that was already waiting when the page opened, with no way to add another', async () => {
    setup([stored('pending')])
    expect(await screen.findByText('Waiting for the first version')).toBeInTheDocument()
    expect(screen.getByText('Longer warm-up')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add change' })).toBeNull()
  })

  it('offers the box again once the waiting change has started, and says which changes started or failed', async () => {
    setup([stored('submitted'), stored('failed', { message_id: 'd2', body: 'Make the bursts shorter', reason: 'revision_limit' })])
    expect(await screen.findByText('Started')).toBeInTheDocument()
    expect(screen.getByText('Could not be made')).toBeInTheDocument()
    expect(screen.getByText('Make the bursts shorter')).toBeInTheDocument()
    expect(await box()).toBeInTheDocument()
  })
})
