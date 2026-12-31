import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { en } from '../i18n/en'
import { classBody } from '../test/classFixtures'
import { json, SIGNED_IN, fakeApi } from '../test/fakeApi'
import { renderAt } from '../test/render'

afterEach(() => {
  vi.unstubAllGlobals()
})

const FIRST = '11111111-1111-4111-8111-111111111111'
const SECOND = '22222222-2222-4222-8222-222222222222'

// #1688: the list is read again after every delete, and here that read never brings anything.
describe('My classes after a delete whose list cannot be read again', () => {
  it('says the delete went through, and after a refused one says the rows may be old', async () => {
    const rows = [classBody({ id: FIRST, title: 'Hills' }), classBody({ id: SECOND, title: 'Sprints' })]
    let reads = 0
    fakeApi({
      'GET /api/auth/session': SIGNED_IN,
      'GET /api/classes': () => (reads++ === 0 ? { classes: rows } : json({ detail: 'down' }, 500)),
      [`DELETE /api/classes/${FIRST}`]: { deleted: true, mowl_workouts_kept: 0, note: 'x' },
      [`DELETE /api/classes/${SECOND}`]: () => json({ detail: { reason: 'call_may_be_running' } }, 409),
    })
    renderAt('/classes')

    await userEvent.click(await screen.findByRole('button', { name: 'Delete class Hills' }))
    await userEvent.click(await screen.findByRole('button', { name: en['class.delete.confirm'] }))
    expect(await screen.findByText(en['read.stale'])).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Delete class Sprints' }))
    await userEvent.click(await screen.findByRole('button', { name: en['class.delete.confirm'] }))
    // The refused delete claims nothing: not that it went through, and the rows are said to be old.
    await waitFor(() => {
      expect(screen.getByText(en['class.page.newestFailed'])).toBeInTheDocument()
    })
    expect(screen.queryByText(en['read.stale'])).toBeNull()
    expect(screen.getByRole('link', { name: 'Sprints', hidden: true })).toBeInTheDocument()
  })
})
