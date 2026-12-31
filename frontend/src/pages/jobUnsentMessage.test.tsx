import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, SESSION_ROUTES, openStream } from '../test/jobFixtures'
import { LIST_PATH, listBody, waitingJob } from '../test/songFixtures'
import { renderAt } from '../test/render'

// #1731: with the plan's coverage lost, the job page can approve a list that a stored message is not in. It says so.

afterEach(cleanup)

const JOB = `/api/jobs/${JOB_ID}`
const PENDING = `/api/classes/${CLASS_ID}/pending-messages`
const LEFT_OUT = /Your last message is not in this class yet/
const message = (status: string) => ({
  message_id: 'd1111111-1111-4111-8111-111111111111',
  body: 'Longer warm-up',
  status,
  reason: null,
  job_id: null,
  created_at: '2026-11-28T10:00:00Z',
})

function open(flags: { composer_flow: boolean; composer_on: boolean }, status = 'pending') {
  const api = fakeApi({
    ...SESSION_ROUTES,
    [`GET ${JOB}`]: waitingJob(),
    [`GET ${JOB}/events`]: openStream,
    [`GET ${LIST_PATH}`]: listBody(),
    'GET /api/connections': { connections: [], ...flags },
    [`GET ${PENDING}`]: { messages: [message(status)] },
  })
  renderAt(`/jobs/${JOB_ID}`)
  return api
}

describe('the job page with a stored message', () => {
  it('says that the message is left out while the plan does not cover the composer', async () => {
    open({ composer_flow: false, composer_on: true })
    expect(await screen.findByText(LEFT_OUT)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve songs' })).toBeEnabled()
  })

  it.each([
    ['the composer covers the plan: the server refuses the approval then', { composer_flow: true, composer_on: true }, 'pending'],
    ['the message was submitted', { composer_flow: false, composer_on: true }, 'submitted'],
  ])('says nothing when %s', async (_why, flags, status) => {
    const api = open(flags, status)
    await screen.findByRole('button', { name: 'Approve songs' })
    await waitFor(() => {
      expect(api.to('GET', '/api/connections')).toHaveLength(1)
    })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(screen.queryByText(LEFT_OUT)).toBeNull()
  })
})
