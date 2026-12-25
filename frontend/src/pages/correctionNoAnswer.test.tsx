import { fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { CLASS_PATH, classBody } from '../test/classFixtures'
import { EDIT_PAGE, editorRoutes, refusal } from '../test/editorApi'
import { json, type Handler } from '../test/fakeApi'
import { later, lost, open, pass, settle } from '../test/openApp'

// A timing correction of a Spotify song with no answer (#1652): the alignment is read, and says whether it was
// stored. A correction is an absolute value, so storing the same one twice changes nothing.

const A = `${CLASS_PATH}/preview/spotify`
const SHA = 'ab'.repeat(32)
const song = (offset: number | null) => ({
  piece: 0,
  song: 1,
  title: 'Song 1',
  artist: 'Artist',
  length_ms: 200_000,
  analysis: { spotdown_job: 'job-1', sha256: SHA, timing_class: 'good' },
  alignment: { offset_ms: 0, source: 'spotdown' },
  correction: offset === null ? null : { offset_ms: offset, set_against_analysis: { map_version: 3, sha256: SHA }, state: 'current' },
})
const alignment = (offset: number | null) => ({ revision_id: 'r1', map_version: 3, crossfade_ms: 10_000, songs: [song(offset)] })

async function panel(put: (store: { offset: number | null }) => Handler) {
  const store: { offset: number | null } = { offset: null }
  const api = await open(
    EDIT_PAGE,
    editorRoutes({
      [`GET ${CLASS_PATH}`]: classBody({ spotify: true }),
      [`GET ${CLASS_PATH}/overlay`]: () => refusal('edit_unavailable'),
      'GET /api/connections/spotify': () => json({}, 500),
      [`GET ${A}/alignment`]: () => json(alignment(store.offset)),
      [`PUT ${A}/corrections/1`]: put(store),
    }),
  )
  return { store, sent: () => api.to('PUT', `${A}/corrections/1`).map((call) => call.body) }
}
const nudge = async (step = 1000) => {
  fireEvent.click(screen.getByTestId(`nudge-plus-${String(step)}`))
  await settle()
}
const value = () => screen.getByTestId('correction-value')

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('a correction with no answer', () => {
  it('that was stored is shown', async () => {
    await panel((store) => () => {
      store.offset = 1000
      return Promise.reject(new TypeError('Failed to fetch'))
    })
    await nudge()
    expect(value()).toHaveTextContent('Your correction: 1.0 s')
    expect(screen.getByText(/It went through after all/)).toBeInTheDocument()
  })

  it('that was not stored can be sent again, as the same value', async () => {
    const { sent } = await panel(() => lost)
    await nudge()
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('the change had not gone through')
    expect(value()).toHaveTextContent('No correction.')
    await nudge()
    expect(sent()).toEqual([{ revision_id: 'r1', offset_ms: 1000 }, { revision_id: 'r1', offset_ms: 1000 }])
  })

  it('waits while it can still be stored: no other is sent before, and a late answer is used', async () => {
    const answer = later()
    const { sent } = await panel(() => answer.handler)
    await nudge()
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(screen.getByTestId('unknown-outcome')).toHaveTextContent('it still can')
    expect(screen.getByTestId('nudge-plus-5000')).toBeDisabled()
    await nudge(5000)
    expect(sent()).toHaveLength(1)
    await answer.give(json(alignment(1000)))
    expect(value()).toHaveTextContent('Your correction: 1.0 s')
    expect(screen.getByTestId('nudge-plus-5000')).toBeEnabled()
  })
})
