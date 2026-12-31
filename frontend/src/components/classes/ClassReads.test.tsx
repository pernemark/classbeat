import { screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PENDING } from '../../test/composerRoutes'
import { CLASS_ID } from '../../test/jobFixtures'
import { firstThen, lost, mount, press } from '../../test/openApp'
import { ClassReads } from './ClassReads'

const MSG = 'd1111111-1111-4111-8111-111111111111'
const change = (status: string) => ({ message_id: MSG, body: 'Longer', status, reason: null, job_id: null, created_at: '2026-11-28T10:00:00Z' })

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it('says that a queued change got no answer, and sends it again when asked (#1652)', async () => {
  const submit = `${PENDING}/${MSG}/submit`
  const api = await mount(<ClassReads classId={CLASS_ID} hasVersion idle reload={vi.fn()} kind={null} />, {
    'GET /api/connections': { connections: [], composer_flow: true },
    [`GET ${PENDING}`]: { messages: [change('pending')] },
    [`POST ${submit}`]: firstThen(lost, change('submitted')),
  })
  expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('We got no answer when we sent your message on.')
  await press('Try again')
  expect(api.to('POST', submit)).toHaveLength(2)
  expect(screen.queryByTestId('unknown-outcome')).toBeNull()
})
