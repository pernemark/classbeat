import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StartNotice } from '../components/StartNotice'
import { ApiError } from '../api/client'
import { ANSWER_TIMEOUT_MS, NoAnswerError, OutcomeUnknownError, type Listener } from '../api/deadline'
import { EndedStartError } from '../api/keyedStart'
import { I18nProvider } from '../i18n/I18n'
import { RouterProvider } from '../router/Router'
import { useStart, type StartOptions } from './useStart'

// One start: which key each press sends, and what the page says and does when no answer comes. What the
// server makes of a key is `jobs/user.py create`: the same key gives the same job, or refuses other choices.

interface Call {
  key: string
  prepared: unknown
  late: Listener
  answer: (job: string) => void
  refuse: (error: unknown) => void
}
const calls: Call[] = []
const done = vi.fn()
const LOST = 'We got no answer. It may have started anyway. Press Go again: if it did, we show you that one, and nothing starts twice.'

function task(key: string, late: Listener, prepared: unknown): Promise<string> {
  return new Promise((answer, refuse) => {
    calls.push({ key, prepared, late, answer, refuse })
  })
}

let options: Partial<StartOptions<string, unknown>> = {}

function Page() {
  const start = useStart()
  const press = () => {
    void start.start<string, unknown>({ scope: 'one', button: 'Go', task, done, describe: () => 'Refused.', ...options })
  }
  return (
    <>
      <button disabled={start.busy} onClick={press}>
        Go
      </button>
      <button disabled={start.pending}>Other</button>
      <StartNotice start={start} classId="c1" />
    </>
  )
}

const show = () =>
  render(
    <I18nProvider initial="en">
      <RouterProvider>
        <Page />
      </RouterProvider>
    </I18nProvider>,
  )
const tick = (what: () => void = () => undefined) =>
  act(async () => {
    what()
    await vi.advanceTimersByTimeAsync(1)
  })
const go = () => tick(() => fireEvent.click(screen.getByRole('button', { name: 'Go' })))
const answerLate = (nth: number) => tick(() => { calls[nth]?.late(true) })
const loseIt = (nth: number) => tick(() => { calls[nth]?.refuse(new OutcomeUnknownError()) })
const other = () => screen.getByRole('button', { name: 'Other' })

beforeEach(() => {
  vi.useFakeTimers()
  calls.length = 0
  options = {}
  done.mockClear()
  window.sessionStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('a start with no answer', () => {
  it('may be pressed again at once, with the same key, and goes to the job of the first', async () => {
    show()
    await go()
    expect(screen.getByRole('button', { name: 'Go' })).toBeDisabled()
    await answerLate(0)
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent(LOST)
    await go()
    expect(calls).toHaveLength(2)
    expect(calls[1]?.key).toBe(calls[0]?.key)
    await tick(() => { calls[1]?.answer('job-1') })
    expect(done).toHaveBeenCalledExactlyOnceWith('job-1')
  })

  it('takes the first answer when it does come', async () => {
    show()
    await go()
    await answerLate(0)
    await tick(() => { calls[0]?.answer('job-1') })
    expect(done).toHaveBeenCalledExactlyOnceWith('job-1')
    expect(screen.queryByText(LOST)).toBeNull()
  })

  it('keeps other actions shut only while an answer can still come', async () => {
    show()
    await go()
    await answerLate(0)
    expect(other()).toBeDisabled()
    await loseIt(0)
    expect(other()).toBeEnabled()
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent(LOST)
  })

  it('keeps the key over a reload of the page', async () => {
    const { unmount } = show()
    await go()
    await loseIt(0)
    unmount()
    show()
    await go()
    expect(calls[1]?.key).toBe(calls[0]?.key)
  })

  it('keeps the key when the browser stores nothing', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    show()
    await go()
    await loseIt(0)
    await go()
    expect(calls[1]?.key).toBe(calls[0]?.key)
    await tick(() => { calls[1]?.answer('job-1') })
    await go()
    expect(calls[2]?.key).not.toBe(calls[0]?.key)
  })
})

describe('the key', () => {
  it('is another one for the next start, once this one is known to have gone through', async () => {
    show()
    await go()
    await tick(() => { calls[0]?.answer('job-1') })
    await go()
    expect(calls[1]?.key).not.toBe(calls[0]?.key)
  })

  it('stays when the server refuses, which writes nothing', async () => {
    show()
    await go()
    await tick(() => { calls[0]?.refuse(new ApiError(409, 'open_job_limit', null, undefined)) })
    expect(screen.getByText('Refused.')).toBeInTheDocument()
    await go()
    expect(calls[1]?.key).toBe(calls[0]?.key)
  })

  it('is refused with other choices when the first did start: says so, and only the next press starts another', async () => {
    show()
    await go()
    await loseIt(0)
    await go()
    await tick(() => { calls[1]?.refuse(new ApiError(409, 'idempotency_mismatch', null, undefined)) })
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('An earlier try did start after all, with what you had chosen then.')
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('To start a new one, press Go.')
    expect(screen.getByRole('link', { name: 'Open the class' })).toHaveAttribute('href', '/en/classes/c1')
    expect(screen.queryByText('Refused.')).toBeNull()
    expect(done).not.toHaveBeenCalled()
    await go()
    expect(calls[2]?.key).not.toBe(calls[0]?.key)
    expect(screen.queryByText(/An earlier try did start/)).toBeNull()
  })
})

describe('a job of an earlier press that is over by now', () => {
  const ended = (nth: number, classId: string | null = null, finished = true) => tick(() => { calls[nth]?.refuse(new EndedStartError(classId, finished)) })
  const notice = () => screen.getByTestId('unknown-outcome')

  it('is not taken for this one, also after the page was left: says so, and only the next press starts another', async () => {
    const { unmount } = show()
    await go()
    unmount()
    await tick(() => { calls[0]?.answer('job-1') })
    show()
    await go()
    expect(calls[1]?.key).toBe(calls[0]?.key)
    await ended(1)
    expect(done).not.toHaveBeenCalled()
    expect(notice()).toHaveTextContent('An earlier try did start after all, and it finished. This time nothing was started.')
    expect(notice()).toHaveTextContent('To start a new one, press Go.')
    expect(screen.getByRole('link', { name: 'Open the class' })).toHaveAttribute('href', '/en/classes/c1')
    await go()
    expect(calls[2]?.key).not.toBe(calls[0]?.key)
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    await tick(() => { calls[2]?.answer('job-2') })
    expect(done).toHaveBeenCalledExactlyOnceWith('job-2')
  })

  it('is shown in its own class, when the answer names it', async () => {
    show()
    await go()
    await ended(0, 'c2')
    expect(screen.getByRole('link', { name: 'Open the class' })).toHaveAttribute('href', '/en/classes/c2')
  })

  it('has no link on the page of that class, and one to it that stays in the app elsewhere', async () => {
    window.history.replaceState(null, '', '/en/classes/c2')
    try {
      const { unmount } = show()
      await go()
      await ended(0, 'c2')
      expect(notice()).toHaveTextContent('An earlier try did start after all')
      expect(screen.queryByRole('link')).toBeNull()
      unmount()

      show()
      await go()
      await ended(1) // the notice's own class, c1
      const link = screen.getByRole('link', { name: 'Open the class' })
      // Not prevented, the click would load another document.
      expect(fireEvent.click(link)).toBe(false)
      expect(window.location.pathname).toBe('/en/classes/c1')
      expect(screen.queryByRole('link')).toBeNull()
    } finally {
      window.history.replaceState(null, '', '/')
    }
  })

  it('is said in the words of what was started', async () => {
    options = { ended: 'songs.approval.stopped' }
    show()
    await go()
    await ended(0)
    expect(notice()).toHaveTextContent('The songs were stopped, but the new search did not start.')
  })

  it('leaves the key alone when a newer press took over, which may still be in doubt', async () => {
    show()
    await go()
    await answerLate(0)
    await go()
    await ended(0)
    expect(screen.queryByText(/An earlier try did start/)).toBeNull()
    await loseIt(1)
    await go()
    expect(calls[2]?.key).toBe(calls[0]?.key)
  })

  it('reads again before the next press what the start needs', async () => {
    let read = 0
    options = { prepare: () => Promise.resolve(++read), about: 'a' }
    show()
    await go()
    await ended(0)
    await go()
    expect(calls.map((c) => c.prepared)).toEqual([1, 2])
  })
})

describe('what is read before the start', () => {
  it('is not read again for the same choices, so that the repeat sends the same', async () => {
    let read = 0
    const prepare = vi.fn(() => Promise.resolve(++read))
    options = { prepare, about: 'a' }
    show()
    await go()
    await loseIt(0)
    await go()
    expect(prepare).toHaveBeenCalledTimes(1)
    expect(calls.map((c) => c.prepared)).toEqual([1, 1])
  })

  it('is read again for other choices, and after the job started', async () => {
    let read = 0
    options = { prepare: () => Promise.resolve(++read), about: 'a' }
    show()
    await go()
    await loseIt(0)
    options = { ...options, about: 'b' }
    await go()
    await tick(() => { calls[1]?.answer('job-1') })
    await go()
    expect(calls.map((c) => c.prepared)).toEqual([1, 2, 3])
  })

  it('claims nothing about a start when it is what failed', async () => {
    options = { prepare: () => Promise.reject(new NoAnswerError()) }
    show()
    await go()
    expect(calls).toHaveLength(0)
    expect(screen.queryByText(LOST)).toBeNull()
    expect(screen.queryByText('Refused.')).toBeNull()
    expect(screen.getByRole('alert')).not.toBeEmptyDOMElement()
  })
})

describe('a press that a newer one replaced while it was preparing', () => {
  const preparing: { late: Listener; ready: (value: string) => void }[] = []
  beforeEach(() => {
    preparing.length = 0
    options = { prepare: (late) => new Promise((ready) => preparing.push({ late, ready })), about: 'a' }
  })
  const lateThenAgain = async () => {
    const page = show()
    await go()
    await tick(() => { preparing[0]?.late(true) })
    options = { ...options, about: 'b' }
    await go()
    return page
  }
  const ready = (nth: number) => tick(() => { preparing[nth]?.ready(`step ${String(nth)}`) })
  const kept = () => Object.keys(window.sessionStorage)

  it('starts nothing and makes no key when the newer one is done', async () => {
    await lateThenAgain()
    await ready(1)
    await tick(() => { calls[0]?.answer('job-2') })
    expect(kept()).toEqual([])
    await ready(0)
    expect(calls.map((c) => c.prepared)).toEqual(['step 1'])
    expect(kept()).toEqual([])
    expect(done).toHaveBeenCalledExactlyOnceWith('job-2')
  })

  it('starts nothing when it is ready first, and the newer one still does', async () => {
    await lateThenAgain()
    await ready(0)
    expect(calls).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Go' })).toBeDisabled()
    await ready(1)
    expect(calls.map((c) => c.prepared)).toEqual(['step 1'])
  })

  it('leaves the refusal of the newer one as it is, and what that one prepared', async () => {
    await lateThenAgain()
    await ready(1)
    await tick(() => { calls[0]?.refuse(new ApiError(409, 'open_job_limit', null, undefined)) })
    await ready(0)
    expect(calls).toHaveLength(1)
    expect(screen.getByText('Refused.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go' })).toBeEnabled()
  })

  it('starts nothing after the page was left', async () => {
    const { unmount } = await lateThenAgain()
    unmount()
    await ready(0)
    await ready(1)
    expect(calls).toHaveLength(0)
  })

  it('sends the key that was there when it was pressed', async () => {
    show()
    await go()
    const [scope] = kept()
    const pressed = window.sessionStorage.getItem(scope ?? '')
    expect(pressed).not.toBeNull()
    window.sessionStorage.clear()
    await ready(0)
    expect(calls[0]?.key).toBe(pressed)
    expect(kept()).toEqual([])
  })

  it('can ask in its own task whether it still counts', async () => {
    const waiting: (() => void)[] = []
    options = {
      task: async (key, late, prepared, turn) => {
        const nth = waiting.length
        late(true)
        await new Promise<void>((go) => waiting.push(go))
        turn()
        return task(`${key} ${String(nth)}`, late, prepared)
      },
    }
    show()
    await go()
    await go()
    await tick(() => { waiting[0]?.() })
    expect(calls).toHaveLength(0)
    await tick(() => { waiting[1]?.() })
    expect(calls.map((c) => c.key.split(' ')[1])).toEqual(['1'])
  })
})

describe('a start that could not be sent', () => {
  const unsent = 'songs.approval.stopped'
  const STOPPED = 'The songs were stopped, but the new search did not start.'

  it('says what the preparation did', async () => {
    options = { prepare: () => Promise.resolve(1), unsent }
    show()
    await go()
    await tick(() => { calls[0]?.refuse(new TypeError('Failed to fetch')) })
    expect(screen.getByRole('alert')).toHaveTextContent(STOPPED)
  })

  it('does not say so when the preparation is what failed', async () => {
    options = { prepare: () => Promise.reject(new TypeError('Failed to fetch')), unsent }
    show()
    await go()
    expect(screen.getByRole('alert')).not.toHaveTextContent(STOPPED)
  })

  it('says that an earlier press may have started it', async () => {
    options = { prepare: () => Promise.resolve(1), unsent }
    show()
    await go()
    await loseIt(0)
    await go()
    await tick(() => { calls[1]?.refuse(new NoAnswerError()) })
    expect(screen.getByRole('alert')).toHaveTextContent(LOST)
    expect(calls[1]?.key).toBe(calls[0]?.key)
  })
})

it('waits as long as every other write', () => {
  expect(ANSWER_TIMEOUT_MS).toBe(35_000)
})
