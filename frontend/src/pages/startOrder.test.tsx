import { fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi, json, PLAN_FREE } from '../test/fakeApi'
import { SESSION_ROUTES } from '../test/jobFixtures'
import { renderAt } from '../test/render'
import { SPOTIFY_STATUS_OK, connectionsBody } from '../test/songFixtures'

// #1655: the order of /classes/new in both flows. The text box, then sport and music, then the button; the plan's
// notes, starters and the rest come after it. A refusal and an empty request are said right before the button.

function routes(composer: boolean, extra: Record<string, unknown> = {}) {
  return {
    ...SESSION_ROUTES,
    'GET /api/connections': { ...connectionsBody(true), composer_flow: composer },
    'GET /api/connections/spotify': SPOTIFY_STATUS_OK,
    'GET /api/music/mowl-playlists': { playlists: [] },
    'GET /api/account/plan': PLAN_FREE,
    ...extra,
  }
}

const follows = (first: Element, then: Element) =>
  (first.compareDocumentPosition(then) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

afterEach(() => {
  window.sessionStorage.clear()
})

describe.each([
  { flow: 'the composer', composer: true, start: /^Start/, music: /Add music/ },
  { flow: 'the start screen', composer: false, start: 'Design my class', music: /^Music/ },
])('$flow', ({ composer, start, music }) => {
  it('has sport and music between the words and the button, and the notes after it', async () => {
    fakeApi(routes(composer))
    renderAt('/classes/new')
    const note = await screen.findByTestId('plan-length')
    const words = screen.getByLabelText('Describe your class')
    const button = screen.getByRole('button', { name: start })
    const musicButton = screen.getByRole('button', { name: music })
    expect(follows(words, musicButton)).toBe(true)
    expect(follows(musicButton, button)).toBe(true)
    expect(follows(button, note)).toBe(true)
    if (!composer) expect(follows(button, screen.getByRole('group', { name: 'Starter ideas' }))).toBe(true)
    expect(screen.queryByRole('heading', { name: 'Length' })).toBeNull()
    expect(words).not.toHaveAttribute('aria-describedby')
  })

  it.each([
    ['an empty request', '', 'Describe your class first.'],
    ['a refused start', 'A hill ride', /used your 3 classes/],
  ])('says %s between the music and the button', async (_, text, message) => {
    fakeApi(
      routes(composer, {
        'POST /api/jobs': () =>
          json({ detail: { reason: 'quota', quota: 'classes', limit: 3, used: 3, period_end: '2026-11-01T00:00:00Z' } }, 409),
      }),
    )
    renderAt('/classes/new')
    await screen.findByTestId('plan-length')
    fireEvent.change(screen.getByLabelText('Describe your class'), { target: { value: text } })
    const button = screen.getByRole('button', { name: start })
    fireEvent.click(button)
    const said = await screen.findByText(message)
    expect(follows(screen.getByRole('button', { name: music }), said)).toBe(true)
    expect(follows(said, button)).toBe(true)
    // A refusal a bigger plan would lift has its way to the plans there too, not at the top of the form.
    if (text !== '') {
      const upgrade = screen.getByTestId('upgrade')
      expect(follows(screen.getByRole('button', { name: music }), upgrade)).toBe(true)
      expect(follows(upgrade, button)).toBe(true)
    }
  })

  it('says a missing Spotify between the music and the button', async () => {
    fakeApi(routes(composer, { 'POST /api/jobs': () => json({ detail: { reason: 'needs_spotify' } }, 409) }))
    renderAt('/classes/new')
    await screen.findByTestId('plan-length')
    fireEvent.change(screen.getByLabelText('Describe your class'), { target: { value: 'A hill ride' } })
    const button = screen.getByRole('button', { name: start })
    fireEvent.click(button)
    const prompt = await screen.findByTestId('spotify-prompt')
    expect(follows(screen.getByRole('button', { name: music }), prompt)).toBe(true)
    expect(follows(prompt, button)).toBe(true)
  })
})
