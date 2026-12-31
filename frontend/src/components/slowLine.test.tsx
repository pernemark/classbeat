import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { SLOW_AFTER_MS } from '../api/slow'
import { en } from '../i18n/en'
import { classBody } from '../test/classFixtures'
import { editorRoutes } from '../test/editorApi'
import { json } from '../test/fakeApi'
import { later, never, open, pass, press } from '../test/openApp'

// The one line that says it takes longer than usual (#1727), for a read and for a write.

const SLOW = en['common.slow']
const SECOND = '99999999-9999-4999-8999-999999999999'
const two = () => ({ classes: [classBody({ title: 'Hills' }), classBody({ id: SECOND, title: 'Sprints' })] })
const DELETE = `DELETE /api/classes/${SECOND}`

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(async () => {
  // The count is the module's own: a request a test left open is past its late state after this.
  await pass(ANSWER_TIMEOUT_MS)
  vi.useRealTimers()
})

describe('a read that takes long', () => {
  it('says so under what is there, until the read is given up', async () => {
    await open('/en', editorRoutes({ 'GET /api/classes': never }))
    // `open` has let a few tens of milliseconds pass.
    await pass(SLOW_AFTER_MS - 1_000)
    expect(screen.queryByText(SLOW)).toBeNull()
    await pass(1_000)
    expect(screen.getByText(SLOW)).toHaveAttribute('role', 'status')
    expect(screen.getByText(en['home.loading'])).toBeInTheDocument()
    await pass(ANSWER_TIMEOUT_MS - SLOW_AFTER_MS)
    expect(screen.queryByText(SLOW)).toBeNull()
    expect(screen.getByText(en['error.noAnswer'])).toBeInTheDocument()
    // The retry is a read of its own.
    await press('Try again')
    expect(screen.queryByText(SLOW)).toBeNull()
    await pass(SLOW_AFTER_MS)
    expect(screen.getByText(SLOW)).toBeInTheDocument()
  })

  it('takes the line away when the answer comes', async () => {
    const sent = later()
    await open('/en', editorRoutes({ 'GET /api/classes': sent.handler }))
    await pass(SLOW_AFTER_MS)
    expect(screen.getByText(SLOW)).toBeInTheDocument()
    await sent.give(json(two()))
    expect(screen.queryByText(SLOW)).toBeNull()
  })
})

describe('a write that takes long', () => {
  async function deleting() {
    const sent = later()
    const api = await open('/en', editorRoutes({ 'GET /api/classes': two, [`GET /api/classes/${SECOND}`]: two().classes[1]!, [DELETE]: sent.handler }))
    await press('Delete class Sprints')
    await press('Yes, delete')
    return { api, sent }
  }

  async function slow() {
    const asked = await deleting()
    await pass(SLOW_AFTER_MS - 1_000)
    expect(screen.queryByText(SLOW)).toBeNull()
    await pass(1_000)
    return asked
  }

  it('says so in the page frame and in the open dialog, with the content still there', async () => {
    await slow()
    const lines = screen.getAllByText(SLOW)
    expect(lines).toHaveLength(2)
    expect(lines.filter((line) => screen.getByRole('dialog').contains(line))).toHaveLength(1)
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Yes, delete' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Hills', hidden: true })).toBeInTheDocument()
  })

  it('gives way to the late state of the call', async () => {
    const { api } = await slow()
    await pass(ANSWER_TIMEOUT_MS - SLOW_AFTER_MS)
    expect(screen.queryByText(SLOW)).toBeNull()
    expect(screen.getByText(/We have no answer yet/)).toBeInTheDocument()
    expect(api.to('DELETE', `/api/classes/${SECOND}`)).toHaveLength(1)
  })

  it.each([
    ['is answered', () => json({ deleted: true, mowl_workouts_kept: 0, note: 'x' })],
    ['is refused', () => json({ detail: { reason: 'call_may_be_running' } }, 409)],
    ['loses its connection', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('takes the line away when it %s', async (_, end) => {
    const { sent } = await slow()
    await sent.give(end())
    expect(screen.queryByText(SLOW)).toBeNull()
  })
})
