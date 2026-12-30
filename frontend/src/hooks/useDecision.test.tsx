import { cleanup, fireEvent, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import type { Operation } from '../api/jobs'
import { UncertainAttach } from '../components/classes/UncertainAttach'
import { UncertainWrite } from '../components/classes/UncertainWrite'
import { UncertainPlayer } from '../components/player/UncertainPlayer'
import { UncertainPlaylist } from '../components/songs/UncertainPlaylist'
import { goTo, heldSession } from '../test/adminLeaving'
import { SIGNED_IN, json, reason, type Handler } from '../test/fakeApi'
import { CLASS_ID, JOB_ID, OPERATION_ID } from '../test/jobFixtures'
import { firstThen, later, lost, mount, never, pass, press, settle } from '../test/openApp'

// Check again and Do it anyway on every undecided external write (#1652). Do it anyway lets the write be made
// again, and by the time a lost one is repeated the same row can stand for a newer write (`operations/user.py`),
// so it is never sent again before the operation was read and seen to be undecided still.

const PATH = `/api/external-operations/${OPERATION_ID}`
const READ = `GET ${PATH}`
const CHECK = `POST ${PATH}/check-again`
const ANYWAY = `POST ${PATH}/do-it-anyway`

const row = (kind: string, state: string) => ({ id: OPERATION_ID, kind, state, resolved_by: null, class_id: CLASS_ID, actionable_at: null })
const operation = (kind: string): Operation => ({ id: OPERATION_ID, kind, state: 'uncertain', resolvedBy: null, classId: CLASS_ID, actionableAt: null })

const over = vi.fn()
interface Panel {
  name: string
  kind: string
  yes: string
  show: () => ReactNode
}
const PANELS: Panel[] = [
  { name: 'the playlist in MOWL', kind: 'mowl_attach_playlist', yes: 'Add it again', show: () => <UncertainAttach jobId={JOB_ID} onResolved={over} /> },
  {
    name: 'the Spotify playlist',
    kind: 'spotify_create_playlist',
    yes: 'Yes, not written',
    show: () => <UncertainPlaylist operations={[operation('spotify_create_playlist')]} onResolved={over} />,
  },
  {
    name: 'a save to MOWL',
    kind: 'mowl_save_workout',
    yes: 'Yes, not saved',
    show: () => <UncertainWrite classId={CLASS_ID} version={0} onDecided={(_, how) => { if (how !== 'still_unsure') over() }} onChanged={() => undefined} />,
  },
  {
    name: 'a send to the player',
    kind: 'player_send',
    yes: 'Yes, it was not sent',
    show: () => <UncertainPlayer keep={() => true} version={0} onDecided={over} onChanged={() => undefined} />,
  },
]

/** The panel, with the server's row in the state the test gives it. */
async function panel({ kind, show }: Panel, routes: Record<string, Handler | object>) {
  const server = { state: 'uncertain' }
  const undecided = () => ({ operations: server.state === 'uncertain' ? [row(kind, 'uncertain')] : [] })
  const api = await mount(show(), {
    'GET /api/external-operations': undecided,
    [`GET /api/external-operations?job_id=${JOB_ID}`]: undecided,
    [READ]: () => row(kind, server.state),
    ...routes,
  })
  return { api, server, sent: () => api.calls.filter((c) => c.method === 'POST').map((c) => c.path.split('/').at(-1)) }
}
const button = (name: string) => screen.getByRole('button', { name })

beforeEach(() => {
  vi.useFakeTimers()
  over.mockClear()
  window.history.replaceState(null, '', '/en/classes/c1')
})
afterEach(() => {
  vi.useRealTimers()
})

describe.each(PANELS)('$name', (one) => {
  it.each([
    ['Check again', ['check-again'], null],
    ['Do it anyway', [], one.yes],
  ])('%s, when the page is left during the session read before it: sends %j', async (first, then, yes) => {
    const session = heldSession(SIGNED_IN)
    const { sent } = await panel(one, { [CHECK]: lost, [ANYWAY]: lost, 'GET /api/auth/session': session.route })
    if (yes !== null) await press(first)
    session.hold()
    await press(yes ?? first)
    await goTo('/en/nowhere')
    cleanup() // the panel is mounted alone, without the pages
    await session.give()
    expect(sent()).toEqual(then)
  })

  it('Do it anyway is sent after that read when the page stays', async () => {
    const session = heldSession(SIGNED_IN)
    const { sent } = await panel(one, { [ANYWAY]: lost, 'GET /api/auth/session': session.route })
    await press('Do it anyway')
    session.hold()
    await press(one.yes)
    await session.give()
    expect(sent()).toEqual(['do-it-anyway'])
  })

  it('Do it anyway, left during that read and decided again after coming back, is not sent a second time about a newer write', async () => {
    const session = heldSession(SIGNED_IN)
    let state = 'uncertain'
    const decided: Handler = () => {
      state = 'failed'
      return json(row(one.kind, state))
    }
    const routes = { [ANYWAY]: decided, 'GET /api/auth/session': session.route }
    await panel(one, routes)
    await press('Do it anyway')
    session.hold()
    await press(one.yes)
    cleanup()
    session.release()
    const { sent } = await panel(one, routes)
    await press('Do it anyway')
    await press(one.yes)
    expect(state).toBe('failed')
    state = 'uncertain' // the next save took the same row over, and has no answer either
    await session.give()
    expect(sent()).toEqual(['do-it-anyway'])
    expect(state).toBe('uncertain')
  })

  it('is not decided twice while the first answer can still come', async () => {
    const { sent } = await panel(one, { [ANYWAY]: never, [CHECK]: never })
    await press('Do it anyway')
    await press(one.yes)
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByRole('alert')).toHaveTextContent('nothing had changed here, but it still can. Wait a little, then press See what happened.')
    expect(button(one.yes)).toBeDisabled()
    await press('See what happened')
    expect(sent()).toEqual(['do-it-anyway'])
  })

  it('may be decided again once the answer is lost and the operation was seen undecided', async () => {
    const { sent } = await panel(one, { [CHECK]: firstThen(lost, () => json(row(one.kind, 'uncertain'))) })
    await press('Check again')
    expect(screen.getByRole('alert')).toHaveTextContent('nothing had changed here. You can press the button again.')
    expect(over).not.toHaveBeenCalled()
    await press('Check again')
    expect(sent()).toEqual(['check-again', 'check-again'])
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  })

  it('stays shut while the operation cannot be read, and claims nothing', async () => {
    const { sent } = await panel(one, { [ANYWAY]: lost, [READ]: () => reason(503, 'x') })
    await press('Do it anyway')
    await press(one.yes)
    expect(screen.getByRole('alert')).toHaveTextContent('we cannot tell what happened')
    expect(button(one.yes)).toBeDisabled()
    expect(over).not.toHaveBeenCalled()
    expect(sent()).toEqual(['do-it-anyway'])
  })

  it('counts as decided when the operation says so', async () => {
    const { server, sent } = await panel(one, {
      [ANYWAY]: () => {
        server.state = 'failed'
        return Promise.reject(new TypeError('Failed to fetch'))
      },
    })
    await press('Do it anyway')
    await press(one.yes)
    expect(over).toHaveBeenCalled()
    expect(screen.queryByTestId('unknown-outcome')).toBeNull()
    expect(sent()).toEqual(['do-it-anyway'])
  })

  it('says it was settled when the operation is gone', async () => {
    const { sent } = await panel(one, { [CHECK]: lost, [READ]: () => reason(404, 'not_found') })
    await press('Check again')
    expect(document.body).toHaveTextContent('That was already settled.')
    expect(sent()).toEqual(['check-again'])
  })
})

describe('a playlist card whose operation was settled in another way', () => {
  const PLAYLIST = PANELS[1]!
  const shut = () => {
    for (const name of ['Check again', 'Do it anyway']) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(over).toHaveBeenCalledOnce()
    expect(screen.getByRole('heading')).toHaveFocus()
  }

  it('loses its buttons when it is gone', async () => {
    await panel(PLAYLIST, { [CHECK]: lost, [READ]: () => reason(404, 'not_found') })
    await press('Check again')
    expect(document.body).toHaveTextContent('That was already settled.')
    shut()
  })

  it.each([
    ['succeeded', 'That was already settled.', 'The playlist is in your Spotify.'],
    // Whether it was checked or decided is not in the row: nothing is claimed about Spotify.
    ['failed', 'That was already settled.', null],
  ])('loses its buttons after a refusal when it %s meanwhile', async (state, settled, found) => {
    const { server } = await panel(PLAYLIST, { [ANYWAY]: () => reason(409, 'not_uncertain') })
    server.state = state
    await press('Do it anyway')
    await press(PLAYLIST.yes)
    expect(screen.getByRole('alert')).toHaveTextContent(settled)
    if (found === null) expect(document.body).not.toHaveTextContent('Nothing was written')
    else expect(document.body).toHaveTextContent(found)
    expect(screen.queryByRole('button')).toBeNull()
    shut()
  })

  it.each([
    ['it is undecided still', {}],
    ['it cannot be read', { [READ]: () => reason(503, 'x') }],
  ])('keeps its buttons when %s', async (_, routes) => {
    await panel(PLAYLIST, { [CHECK]: () => reason(409, 'call_may_be_running'), ...routes })
    await press('Check again')
    expect(screen.getByRole('alert')).toHaveTextContent('We may still be writing to Spotify')
    expect(button('Check again')).toBeEnabled()
    expect(over).not.toHaveBeenCalled()
  })

  // The write is at work again, or a look in another tab ended first.
  const NOT_YET = 'That did not count, and this is not settled yet. Wait a little, then press Check again.'
  const UNREAD = 'That did not count, and we could not look whether this is settled by now. Press Check again.'
  it.each([
    ['is undecided still', 'uncertain', {}, NOT_YET],
    ['is being written', 'pending', {}, NOT_YET],
    ['cannot be read', 'uncertain', { [READ]: () => reason(503, 'x') }, UNREAD],
  ])('does not call it settled when it was refused and %s, and asks to check again', async (_, state, routes, says) => {
    const { server, sent } = await panel(PLAYLIST, {
      [ANYWAY]: () => reason(409, 'not_uncertain'),
      [CHECK]: () => json(row(PLAYLIST.kind, 'succeeded')),
      ...routes,
    })
    server.state = state
    await press('Do it anyway')
    await press(PLAYLIST.yes)
    expect(screen.getByRole('alert')).toHaveTextContent(says)
    expect(document.body).not.toHaveTextContent('already settled')
    expect(over).not.toHaveBeenCalled()
    await press('Check again')
    expect(sent()).toEqual(['do-it-anyway', 'check-again'])
    expect(document.body).not.toHaveTextContent('That did not count')
    shut()
  })

  it('does not call it settled when it seemed gone and then could not be read', async () => {
    await panel(PLAYLIST, { [CHECK]: lost, [READ]: firstThen(() => reason(404, 'not_found'), () => reason(503, 'x')) })
    await press('Check again')
    expect(document.body).toHaveTextContent('we could not look whether this is settled by now. Press Check again.')
    expect(document.body).not.toHaveTextContent('already settled')
    expect(button('Check again')).toBeEnabled()
  })

  it('counts two that are decided at the same time', async () => {
    const other = '99999999-9999-4999-8999-999999999999'
    const answers = [later(), later()]
    const both = [operation('spotify_create_playlist'), { ...operation('spotify_replace_items'), id: other }]
    await mount(<UncertainPlaylist operations={both} onResolved={over} />, {
      [CHECK]: answers[0]!.handler,
      [`POST /api/external-operations/${other}/check-again`]: answers[1]!.handler,
    })
    for (const one of screen.getAllByRole('button', { name: 'Check again' })) fireEvent.click(one)
    await settle()
    await answers[0]!.give(json(row('spotify_create_playlist', 'succeeded')))
    expect(over).not.toHaveBeenCalled()
    await answers[1]!.give(json({ ...row('spotify_replace_items', 'failed'), id: other }))
    expect(over).toHaveBeenCalledOnce()
  })
})

it('a refusal that comes after the operation was found decided changes nothing more', async () => {
  const answer = later()
  const changed = vi.fn()
  const { server } = await panel(
    { ...PANELS[2]!, show: () => <UncertainWrite classId={CLASS_ID} version={0} onDecided={() => { over() }} onChanged={changed} /> },
    { [CHECK]: answer.handler },
  )
  await press('Check again')
  server.state = 'succeeded'
  await pass(ANSWER_TIMEOUT_MS)
  await settle()
  expect(over).toHaveBeenCalledOnce()
  await answer.give(reason(409, 'not_uncertain'))
  expect(changed).not.toHaveBeenCalled()
})

it('a late answer that does come takes the place of the notice', async () => {
  const answer = later()
  await panel(PANELS[0]!, { [CHECK]: answer.handler })
  await press('Check again')
  await pass(ANSWER_TIMEOUT_MS)
  expect(screen.getByTestId('unknown-outcome')).toBeInTheDocument()
  await answer.give(json(row('mowl_attach_playlist', 'uncertain')))
  expect(screen.queryByTestId('unknown-outcome')).toBeNull()
  expect(document.body).toHaveTextContent('We still cannot tell whether the playlist was added.')
})

it('the attach card given its operations has its buttons at once, without a read of its own (#1652)', async () => {
  const api = await mount(
    <UncertainAttach jobId={JOB_ID} found={[operation('mowl_attach_playlist')]} accept={() => true} onResolved={over} />,
    { [`GET /api/external-operations?job_id=${JOB_ID}`]: never },
  )
  expect(button('Check again')).toBeEnabled()
  expect(screen.queryByText('Loading…')).toBeNull()
  expect(api.calls.filter((c) => c.path.startsWith('/api/external-operations'))).toHaveLength(0)
  fireEvent.click(button('Do it anyway'))
  await settle()
  expect(button('Add it again')).toBeEnabled()
})
