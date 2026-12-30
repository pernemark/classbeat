import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { CLASS_PATH, REVISE_JOB, classBody, classRoutes } from '../test/classFixtures'
import { reason, type Handler } from '../test/fakeApi'
import { CLASS_ID, jobBody, openStream } from '../test/jobFixtures'
import { firstThen, later, lost, never, open, pass, press, settle } from '../test/openApp'

// The hand-off of a class that has no version yet, with no answer (#1652): the design from a reading, its
// retry after a refusal, reading again with other answers, and "Interpret again" in a new class. The server
// makes one job of each however often it is asked, so asking again is offered and does no harm.

const PAGE = `/en/classes/${CLASS_ID}`
const NO_VERSION = { current_revision_id: null, current_revision_number: null, revision_count: 0 }
const READING = 'd1111111-1111-4111-8111-111111111111'
const READ_AGAIN = 'd2222222-2222-4222-8222-222222222222'
const NEW_CLASS = '55555555-5555-4555-8555-555555555555'
const NEW_JOB = '66666666-6666-4666-8666-666666666666'
const INTERPRETATION = `GET ${CLASS_PATH}/interpretation`
const DESIGN = `${CLASS_PATH}/design-from-interpretation`
const REREAD = `${CLASS_PATH}/reread`
const AGAIN = `${CLASS_PATH}/interpret-again`
const LENGTH_Q = { topic: 'length', text: 'How long should it be?', options: ['30 minutes', '45 minutes', '60 minutes'], assumed_index: 1 }

type Routes = Record<string, Handler | object>
const reading = (extra: Record<string, unknown> = {}) => ({ interpret_job_id: READING, refusal: null, design_job: null, items: [], ...extra })
const page = (routes: Routes) => open(PAGE, { ...classRoutes({ cls: NO_VERSION, revisions: [] }), ...routes })
const designing = {
  [`GET /api/jobs/${REVISE_JOB}`]: jobBody('running', { id: REVISE_JOB }),
  [`GET /api/jobs/${REVISE_JOB}/events`]: openStream,
}
const design = () => press('Design this class')

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('the design with no answer', () => {
  it('shows the design when the reading says that it did start, and asks for no other', async () => {
    let started = false
    const api = await page({
      ...designing,
      [INTERPRETATION]: () => reading({ design_job: started ? { job_id: REVISE_JOB } : null }),
      [`GET ${CLASS_PATH}`]: () => classBody({ ...NO_VERSION, open_job: started ? { id: REVISE_JOB, kind: 'design_draft', state: 'running' } : null }),
      [`POST ${DESIGN}`]: () => {
        started = true
        return new Promise(() => undefined)
      },
    })
    await design()
    await pass(ANSWER_TIMEOUT_MS)
    await pass(3000)
    await settle()
    expect(screen.getByRole('heading', { name: 'Designing your class…' })).toBeInTheDocument()
    expect(api.to('POST', DESIGN)).toHaveLength(1)
  })

  it('asks once more by itself, for the same reading, then leaves it to the instructor', async () => {
    const api = await page({ [INTERPRETATION]: reading(), [`POST ${DESIGN}`]: lost })
    await design()
    await pass(60_000)
    await settle()
    expect(api.to('POST', DESIGN).map((call) => call.body)).toEqual([{ interpret_job_id: READING }, { interpret_job_id: READING }])
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('we cannot tell whether the design has started')
    expect(screen.getByTestId('unknown-outcome')).toHaveFocus()
    await press('Try again')
    expect(api.to('POST', DESIGN)[2]?.body).toEqual({ interpret_job_id: READING })
  })

  it('sends nothing more once the page was left', async () => {
    const api = await page({ [INTERPRETATION]: reading(), [`POST ${DESIGN}`]: lost, 'GET /api/classes': { classes: [], next_cursor: null } })
    await design()
    fireEvent.click(within(screen.getByRole('main')).getAllByRole('link', { name: 'My classes' })[0]!)
    await settle()
    await pass(60_000)
    expect(api.to('POST', DESIGN)).toHaveLength(1)
  })
})

describe('Try again after a refusal, with no answer', () => {
  it('says so, and the hand-off is read again', async () => {
    const api = await page({ [INTERPRETATION]: reading({ refusal: { reason: 'busy' } }), [`POST ${DESIGN}`]: never })
    const before = api.to('GET', `${CLASS_PATH}/interpretation`).length
    await press('Try again')
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('Press Try again again')
    expect(api.to('GET', `${CLASS_PATH}/interpretation`).length).toBeGreaterThan(before)
    expect(api.to('POST', DESIGN)).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
  })
})

describe('Interpret again with no answer', () => {
  const routes = (again: Handler): Routes => ({
    [INTERPRETATION]: reading({ refusal: { reason: 'not_connected' } }),
    [`POST ${AGAIN}`]: again,
    [`GET /api/jobs/${NEW_JOB}`]: jobBody('queued', { id: NEW_JOB, kind: 'interpret_request', class_id: NEW_CLASS }),
  })

  it('works again, and opens the class that was made', async () => {
    await page(routes(firstThen(lost, { job_id: NEW_JOB })))
    await press('Interpret again')
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('Press Interpret again again')
    await press('Interpret again')
    expect(window.location.pathname).toBe(`/en/classes/${NEW_CLASS}`)
  })

  it('does not take someone away who left the page meanwhile', async () => {
    const answer = later()
    await page({ ...routes(answer.handler), 'GET /api/classes': { classes: [], next_cursor: null } })
    await press('Interpret again')
    fireEvent.click(within(screen.getByRole('main')).getAllByRole('link', { name: 'My classes' })[0]!)
    await settle()
    const left = window.location.pathname
    expect(left).not.toBe(PAGE)
    await answer.give({ job_id: NEW_JOB })
    expect(window.location.pathname).toBe(left)
  })
})

describe('Update the reading with no answer', () => {
  const choose = async () => {
    fireEvent.click(screen.getByRole('radio', { name: /60 minutes/ }))
    await press('Update the reading')
  }

  it('goes on when the class is being read again', async () => {
    let asked = false
    const api = await page({
      [INTERPRETATION]: reading({ questions: [LENGTH_Q] }),
      [`GET ${CLASS_PATH}`]: () => classBody({ ...NO_VERSION, open_job: asked ? { id: READ_AGAIN, kind: 'interpret_request', state: 'running' } : null }),
      [`GET /api/jobs/${READ_AGAIN}`]: jobBody('running', { id: READ_AGAIN, kind: 'interpret_request' }),
      [`POST ${REREAD}`]: () => {
        asked = true
        return new Promise(() => undefined)
      },
    })
    await choose()
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(screen.getByText('Reading your request.')).toBeInTheDocument()
    expect(screen.queryByText(/We got no answer/)).toBeNull()
    expect(api.to('POST', REREAD)).toHaveLength(1)
  })

  it('keeps the answers and says so when it is not, and the same ones can be sent again', async () => {
    const api = await page({
      [INTERPRETATION]: reading({ questions: [LENGTH_Q] }),
      [`GET /api/jobs/${READ_AGAIN}`]: jobBody('running', { id: READ_AGAIN, kind: 'interpret_request' }),
      [`POST ${REREAD}`]: firstThen(lost, { job_id: READ_AGAIN }),
    })
    await choose()
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('Your answers are kept here')
    expect(screen.getByRole('radio', { name: /60 minutes/ })).toBeChecked()
    await press('Update the reading')
    const [a, b] = api.to('POST', REREAD)
    expect(b?.body).toEqual(a?.body)
    // A wait is said politely, and is no notice (ADR 0043 section 2).
    const waits = screen.getAllByRole('status').filter((line) => line.textContent === 'Reading your request.')
    expect(waits).toHaveLength(1)
    expect(waits[0]?.closest('.notice')).toBeNull()
  })

  it('a late answer changes nothing once the instructor went on to the design', async () => {
    const answer = later()
    const api = await page({
      ...designing,
      [INTERPRETATION]: reading({ questions: [LENGTH_Q] }),
      [`GET /api/jobs/${READ_AGAIN}`]: jobBody('running', { id: READ_AGAIN, kind: 'interpret_request' }),
      [`POST ${REREAD}`]: answer.handler,
      [`POST ${DESIGN}`]: never,
    })
    await choose()
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    fireEvent.click(screen.getByRole('radio', { name: /45 minutes/ }))
    await design()
    expect(api.to('POST', DESIGN)).toHaveLength(1)
    await answer.give({ job_id: READ_AGAIN })
    await pass(3000)
    expect(api.to('GET', `/api/jobs/${READ_AGAIN}`)).toHaveLength(0)
    expect(screen.queryByText('Reading your request.')).toBeNull()
  })

  const refusedLate = async () => {
    const answer = later()
    await page({ [INTERPRETATION]: reading({ questions: [LENGTH_Q] }), [`POST ${REREAD}`]: firstThen(answer.handler, never) })
    await choose()
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('Your answers are kept here')
    return answer
  }

  it('a refusal that comes late is said as one, in place of asking for another press', async () => {
    const answer = await refusedLate()
    await answer.give(reason(409, 'class_busy'))
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0)
    expect(screen.getByRole('radio', { name: /60 minutes/ })).toBeChecked()
  })

  it('a refusal of a press that a newer one replaced says nothing', async () => {
    const answer = await refusedLate()
    await press('Update the reading')
    await answer.give(reason(409, 'class_busy'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a refusal is still said as one', async () => {
    await page({ [INTERPRETATION]: reading({ questions: [LENGTH_Q] }), [`POST ${REREAD}`]: () => reason(409, 'class_busy') })
    await choose()
    expect(screen.queryByText(/We got no answer/)).toBeNull()
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0)
  })
})
