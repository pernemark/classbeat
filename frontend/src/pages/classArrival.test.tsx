import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { animationEnd, fakeAnimations, fakeObservers } from '../test/animations'
import { CLASS_PATH, REV1, REV2, REVISE_JOB, classBody, classRoutes, revisionBody, summaryBody } from '../test/classFixtures'
import { fakeApi } from '../test/fakeApi'
import { CLASS_ID, SESSION_ROUTES, jobBody } from '../test/jobFixtures'
import { renderAt } from '../test/render'

fakeAnimations()
const observers = fakeObservers()

const PAGE = `/classes/${CLASS_ID}`
const JOB = `/api/jobs/${REVISE_JOB}`
const NO_VERSION = {
  current_revision_id: null,
  current_revision_number: null,
  revision_count: 0,
  open_job: { id: REVISE_JOB, kind: 'design_draft', state: 'running' },
}

afterEach(() => {
  vi.restoreAllMocks()
})

/** A class whose first design is running or, with `state`, was over before the page asked for the job. */
function designing(state = 'running', kind = 'design_draft') {
  let done = false
  let reads = 0
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined
  const api = fakeApi({
    ...SESSION_ROUTES,
    ...classRoutes(),
    [`GET ${CLASS_PATH}`]: () => {
      const open = { ...NO_VERSION, open_job: { ...NO_VERSION.open_job, kind } }
      reads += 1
      // An over design: the first answer still names its job, the next one has the version.
      done ||= state !== 'running' && reads > 1
      return classBody(done ? { revision_count: 2 } : open)
    },
    [`GET ${CLASS_PATH}/revisions`]: () => ({ revisions: done ? [summaryBody(REV1, 1), summaryBody(REV2, 2, { is_current: false })] : [] }),
    [`GET ${CLASS_PATH}/revisions/${REV2}`]: revisionBody(REV2, 2),
    [`GET ${JOB}`]: () => jobBody(done || state !== 'running' ? 'completed' : 'running', { id: REVISE_JOB, kind }),
    [`GET ${JOB}/events`]: () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start: (controller) => {
            stream = controller
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      ),
  })
  const finish = async () => {
    await waitFor(() => {
      expect(stream).toBeDefined()
    })
    done = true
    await act(async () => {
      stream!.enqueue(new TextEncoder().encode('id: 1\nevent: completed\ndata: {}\n\n'))
      stream!.close()
      await Promise.resolve()
    })
  }
  return { api, finish }
}

const chart = () => screen.findByTestId('chart-card')

describe('the placeholder becomes the class', () => {
  it('plays when the design finishes in front of the instructor, once', async () => {
    const { finish } = designing()
    renderAt(PAGE)
    await screen.findByRole('button', { name: 'Stop designing' })
    await finish()
    const card = await chart()
    const ghost = within(card).getByTestId('chart-ghost')
    expect(card).toHaveAttribute('data-arrival', 'waiting')
    observers.made.at(-1)!.show(200)
    expect(card).toHaveAttribute('data-arrival', 'playing')
    animationEnd(ghost)
    expect(screen.queryByTestId('chart-ghost')).toBeNull()
    // Another version, and back: the ordinary draw-in, never the handoff again.
    fireEvent.click(await screen.findByRole('button', { name: /View version 2/ }))
    await waitFor(() => {
      expect(screen.getByTestId('chart-card')).toHaveClass('chart-in')
    })
    expect(screen.queryByTestId('chart-ghost')).toBeNull()
  })

  it.each([
    ['design_with_songs', 'waiting'],
    ['revise_songs', null],
  ])('plays after a watched %s job only if that kind makes the first version', async (kind, arrival) => {
    const { finish, api } = designing('running', kind)
    renderAt(PAGE)
    await waitFor(() => {
      expect(api.to('GET', `${JOB}/events`)).toHaveLength(1)
    })
    await finish()
    expect((await chart()).getAttribute('data-arrival')).toBe(arrival)
  })

  it('does not play for a design that was already over', async () => {
    designing('completed')
    renderAt(PAGE)
    expect(await chart()).toHaveClass('chart-in')
    expect(screen.queryByTestId('chart-ghost')).toBeNull()
  })

  it('does not play when the page was out of sight as the design finished', async () => {
    const { finish } = designing()
    renderAt(PAGE)
    await screen.findByRole('button', { name: 'Stop designing' })
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await finish()
    const card = await chart()
    expect(card).toHaveClass('chart-in')
    expect(screen.queryByTestId('chart-ghost')).toBeNull()
  })

  it('does not play on a later visit to the class', async () => {
    const { finish } = designing()
    const first = renderAt(PAGE)
    await screen.findByRole('button', { name: 'Stop designing' })
    await finish()
    await chart()
    first.unmount()
    renderAt(PAGE)
    expect(await chart()).toHaveClass('chart-in')
    expect(screen.queryByTestId('chart-ghost')).toBeNull()
  })
})
