import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MOWL_ID, SPOTIFY_ID, SPOTIFY_STATUS_OK, connectionsBody } from '../test/songFixtures'
import { fakeApi, json } from '../test/fakeApi'
import { SESSION_ROUTES, jobBody } from '../test/jobFixtures'
import { renderAt } from '../test/render'
import { LOCALES, SPORTS } from '../test/rideSentences'

// #1662: the ride under the form of /classes/new, in both flows. The browser's own undo and the layout are
// e2e/tests/start-ride.spec.ts. The API is faked; nothing here reaches a network.

function routes(composer: boolean) {
  return {
    ...SESSION_ROUTES,
    'GET /api/connections': { ...connectionsBody(true), composer_flow: composer },
    'GET /api/connections/spotify': SPOTIFY_STATUS_OK,
    'GET /api/music/mowl-playlists': { playlists: [] },
    'POST /api/jobs': () => json(jobBody('queued', { kind: 'interpret_request' }), 201),
  }
}

const box = () => screen.findByLabelText<HTMLTextAreaElement>('Describe your class')
const type = async (words: string) => {
  fireEvent.change(await box(), { target: { value: words } })
}
const read = () => within(screen.getByRole('list', { name: 'So far' }))
const ask = () => screen.queryByRole('group', { name: 'Which music?' })

afterEach(() => {
  vi.useRealTimers()
  window.sessionStorage.clear()
})

describe.each([
  ['composer', true, /^Start/],
  ['classic', false, 'Design my class'],
] as const)('the start page, %s', (_, composer, startName) => {
  it('shows an example until there are words, then what was read and what was chosen', async () => {
    fakeApi(routes(composer))
    renderAt('/classes/new')
    await box()
    expect(screen.getByText('An example, not your class.')).toBeInTheDocument()
    expect(ask()).toBeNull()
    await type('3 climbs, hard')
    expect(await screen.findByText('A rough shape')).toBeInTheDocument()
    expect(read().getByRole('button', { name: 'Change 3 climbs' })).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'We chose' })).getByRole('button', { name: 'Change 45 min' })).toBeInTheDocument()
  })

  it('sends the words and nothing of the sketch', async () => {
    const api = fakeApi(routes(composer))
    renderAt('/classes/new')
    await type('3 climbs, hard')
    await screen.findByText('A rough shape')
    fireEvent.click(screen.getByRole('button', { name: startName }))
    await waitFor(() => {
      expect(api.to('POST', '/api/jobs')).toHaveLength(1)
    })
    expect(api.to('POST', '/api/jobs')[0]?.body).toEqual({
      kind: 'interpret_request',
      input: { request: '3 climbs, hard', mowl_connection_id: MOWL_ID, spotify_connection_id: SPOTIFY_ID },
    })
  })

  it('writes a correction and a music choice into the words, and takes the last one back', async () => {
    fakeApi(routes(composer))
    renderAt('/classes/new')
    await type('two climbs, hard')
    fireEvent.click(await screen.findByRole('button', { name: 'Change 2 climbs' }))
    fireEvent.click(screen.getByRole('button', { name: '3 climbs' }))
    expect(await box()).toHaveValue('3 climbs, hard')
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await box()).toHaveValue('two climbs, hard')
    fireEvent.click(within(ask()!).getByRole('button', { name: 'Rock' }))
    expect(await box()).toHaveValue('two climbs, hard. Make it rock music.')
    await waitFor(() => {
      expect(ask()).toBeNull()
    })
  })

  it('draws the shape dashed, a rough one', async () => {
    fakeApi(routes(composer))
    renderAt('/classes/new')
    await type('3 climbs')
    await screen.findByText('A rough shape')
    const outline = screen.getByTestId('start-ride').querySelectorAll('.ride-outline')
    expect(outline.length).toBeGreaterThan(0)
    for (const path of outline) expect(path).toHaveAttribute('stroke-dasharray')
  })

  it('has its live region there, empty, before it has anything to say, and Undo outside it', async () => {
    fakeApi(routes(composer))
    renderAt('/classes/new')
    await box()
    const said = screen.getByTestId('words-said')
    expect(said).toHaveAttribute('role', 'status')
    expect(said).toHaveTextContent('')
    await type('two climbs')
    fireEvent.click(await screen.findByRole('button', { name: 'Change 2 climbs' }))
    fireEvent.click(screen.getByRole('button', { name: '3 climbs' }))
    expect(screen.getByTestId('words-said')).toBe(said)
    expect(said).toHaveTextContent('Your words are changed.')
    expect(said).not.toContainElement(screen.getByRole('button', { name: 'Undo' }))
  })

  it('never lists "no music" as read, for a ride or a run', async () => {
    fakeApi(routes(composer))
    renderAt('/classes/new')
    for (const words of ['45 min ride, no music', '45 min run, no music']) {
      await type(words)
      await screen.findByText('A rough shape')
      await waitFor(() => {
        expect(read().getByRole('button', { name: 'Change 45 min' })).toBeInTheDocument()
      })
      expect(read().queryByRole('button', { name: /no music/i })).toBeNull()
    }
  })

  it('keeps the focus on the page after "No music"', async () => {
    fakeApi(routes(composer))
    renderAt('/classes/new')
    await type('3 climbs')
    await screen.findByText('A rough shape')
    const choice = within(ask()!).getByRole('button', { name: 'No music' })
    choice.focus()
    fireEvent.click(choice)
    expect(screen.getByTestId('read-words')).toContainElement(document.activeElement as HTMLElement)
  })

  it('takes "No music" as the screen\'s own choice, never as words', async () => {
    const api = fakeApi(routes(composer))
    renderAt('/classes/new')
    await type('3 climbs')
    await screen.findByText('A rough shape')
    fireEvent.click(within(ask()!).getByRole('button', { name: 'No music' }))
    expect(ask()).toBeNull()
    expect(await box()).toHaveValue('3 climbs')
    fireEvent.click(screen.getByRole('button', { name: startName }))
    await waitFor(() => {
      expect(api.to('POST', '/api/jobs')).toHaveLength(1)
    })
    expect(api.to('POST', '/api/jobs')[0]?.body).toMatchObject({ input: { request: '3 climbs', music_override: { source: 'none' } } })
  })

  it('shows and sends the sport the words name, whatever else they refuse', async () => {
    const api = fakeApi({ ...routes(composer), 'POST /api/jobs': () => json({ detail: { reason: 'class_busy' } }, 409) })
    renderAt('/classes/new')
    await box()
    let sent = 0
    // two runs and two rides of each language, with the reviews' first
    for (const [words, sport] of LOCALES.flatMap((locale) =>
      (['running', 'cycling'] as const).flatMap((one) => SPORTS[locale].filter(([, named]) => named === one).slice(0, 2)),
    )) {
      await type(words)
      if (composer) expect(screen.getByRole('combobox', { name: 'Sport' }), words).toHaveValue(sport)
      else expect(within(screen.getByRole('group', { name: 'Sport' })).getByRole('button', { name: 'Running' }), words).toHaveAttribute('aria-pressed', String(sport === 'running'))
      // a run is offered no "No music", which would be sent
      await waitFor(() => {
        const none = screen.queryByTestId('music-ask')
        if (sport === 'running' && none !== null) expect(within(none).queryByRole('button', { name: 'No music' })).toBeNull()
      })
      fireEvent.click(await screen.findByRole('button', { name: startName }))
      sent += 1
      await waitFor(() => {
        expect(api.to('POST', '/api/jobs')).toHaveLength(sent)
      })
      expect(api.to('POST', '/api/jobs').at(-1)?.body).toEqual({
        kind: 'interpret_request',
        input: { request: words, mowl_connection_id: MOWL_ID, spotify_connection_id: SPOTIFY_ID },
      })
      await waitFor(() => {
        expect(screen.getByRole('button', { name: startName })).toBeEnabled()
      })
    }
    expect(sent).toBe(12)
  })

  it('lets the sport follow the words that are read, also after a tap on the sport', async () => {
    const api = fakeApi(routes(composer))
    renderAt('/classes/new')
    await box()
    const isRunning = (yes: boolean) => {
      if (composer) expect(screen.getByRole('combobox', { name: 'Sport' })).toHaveValue(yes ? 'running' : 'cycling')
      else expect(within(screen.getByRole('group', { name: 'Sport' })).getByRole('button', { name: 'Running' })).toHaveAttribute('aria-pressed', String(yes))
    }
    await type('not a run, 45 min')
    isRunning(false)
    await type('a 45 min run')
    isRunning(true)
    // picked by hand too, which is sent whatever the words say, until the words are corrected
    if (composer) fireEvent.change(screen.getByRole('combobox', { name: 'Sport' }), { target: { value: 'running' } })
    else fireEvent.click(within(screen.getByRole('group', { name: 'Sport' })).getByRole('button', { name: 'Running' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Change Running' }))
    fireEvent.click(within(screen.getByTestId('read-words')).getByRole('button', { name: 'Cycling' }))
    expect(await box()).toHaveValue('a 45 min run. Make it a cycling class.')
    isRunning(false)
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    isRunning(true)
    fireEvent.click(await screen.findByRole('button', { name: 'Change Running' }))
    fireEvent.click(within(screen.getByTestId('read-words')).getByRole('button', { name: 'Cycling' }))
    fireEvent.click(screen.getByRole('button', { name: startName }))
    await waitFor(() => {
      expect(api.to('POST', '/api/jobs')).toHaveLength(1)
    })
    expect(api.to('POST', '/api/jobs')[0]?.body).toEqual({
      kind: 'interpret_request',
      input: { request: 'a 45 min run. Make it a cycling class.', mowl_connection_id: MOWL_ID, spotify_connection_id: SPOTIFY_ID },
    })
  })

  it('offers a running class no "No music"', async () => {
    fakeApi(routes(composer))
    renderAt('/classes/new')
    await type('a 45 minute run')
    await screen.findByText('A rough shape')
    expect(within(ask()!).getAllByRole('button').map((b) => b.textContent)).toEqual(['House', 'Pop', 'Rock'])
  })

  it('reads the shape out once the words have stood still for a second', async () => {
    fakeApi(routes(composer))
    renderAt('/classes/new')
    const area = await box()
    vi.useFakeTimers()
    const write = (words: string) => {
      fireEvent.change(area, { target: { value: words } })
    }
    write('3 climbs')
    act(() => {
      vi.advanceTimersByTime(800)
    })
    write('3 climbs, ')
    act(() => {
      vi.advanceTimersByTime(800)
    })
    expect(screen.getByTestId('ride-said')).toHaveTextContent('')
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(screen.getByTestId('ride-said')).toHaveTextContent('Rough shape: 45 min, 3 climbs, moderate.')
  })
})
