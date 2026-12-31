import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../api/deadline'
import { en } from '../i18n/en'
import { CLASS_PATH, classBody } from '../test/classFixtures'
import { EDIT_PAGE, editorRoutes } from '../test/editorApi'
import { json, type Handler } from '../test/fakeApi'
import { firstThen, later, never, open, pass, press, settle } from '../test/openApp'

// The first read of Home, My classes, a class and its editor (#1726): no answer is told apart from a failure,
// and a re-read of a list keeps its rows.

const NO_ANSWER = en['error.noAnswer']
const failed: Handler = () => json({}, 500)

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const PAGES = [
  { name: 'Home', url: '/en', path: '/api/classes', message: en['home.loadFailed'] },
  { name: 'My classes', url: '/en/classes', path: '/api/classes', message: en['class.list.failed'] },
  { name: 'the class page', url: CLASS_PATH.replace('/api', ''), path: CLASS_PATH, message: en['class.page.failed'] },
  { name: 'the editor', url: EDIT_PAGE, path: CLASS_PATH, message: en['editor.loadFailed'] },
]

const routes = (path: string, answer: Handler) =>
  editorRoutes({ 'GET /api/classes': { classes: [classBody()] }, [`GET ${path}`]: answer })

describe.each(PAGES)('$name, when its first read brings nothing', ({ url, path, message }) => {
  it('says that it stopped waiting, and reads again on request', async () => {
    const api = await open(url, routes(path, never))
    expect(screen.queryByText(NO_ANSWER)).toBeNull()
    await pass(ANSWER_TIMEOUT_MS)
    expect(screen.getByText(NO_ANSWER)).toBeInTheDocument()
    expect(screen.queryByText(message)).toBeNull()
    const asked = api.to('GET', path).length
    await press('Try again')
    expect(api.to('GET', path)).toHaveLength(asked + 1)
    // Open again: the box stays, with a button that sends nothing.
    await press('Try again')
    expect(api.to('GET', path)).toHaveLength(asked + 1)
    expect(screen.queryByText(NO_ANSWER)).toBeNull()
  })

  it('says that it failed', async () => {
    await open(url, routes(path, failed))
    expect(within(screen.getByTestId('read-failed')).getByText(message)).toBeInTheDocument()
    expect(screen.queryByText(NO_ANSWER)).toBeNull()
  })
})

const SECOND = '99999999-9999-4999-8999-999999999999'
const two = () => ({ classes: [classBody({ title: 'Hills' }), classBody({ id: SECOND, title: 'Sprints' })] })

const LISTS = [
  { name: 'Home', url: '/en' },
  { name: 'My classes', url: '/en/classes' },
]

describe.each(LISTS)('$name, after a deletion', ({ url }) => {
  async function deleted() {
    const again = later()
    await open(url, {
      'GET /api/classes': firstThen(two, again.handler),
      [`DELETE /api/classes/${SECOND}`]: { deleted: true, mowl_workouts_kept: 0, note: 'x' },
    })
    await press('Delete class Sprints')
    await press('Yes, delete')
    return again
  }

  it('keeps the list while it is read again, without the deleted row', async () => {
    const again = await deleted()
    expect(screen.getByRole('link', { name: 'Hills' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Sprints' })).toBeNull()
    await again.give(json({ classes: [classBody({ title: 'Hills' })] }))
    expect(screen.queryByRole('link', { name: 'Sprints' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Hills' })).toBeInTheDocument()
  })

  it.each([
    ['brings nothing', () => pass(ANSWER_TIMEOUT_MS)],
    ['fails', (again: ReturnType<typeof later>) => again.give(json({}, 500))],
  ])('keeps the rows and says they are old when the read %s', async (_, end) => {
    const again = await deleted()
    await end(again)
    expect(screen.getByText(en['read.stale'])).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Hills' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Sprints' })).toBeNull()
    await press('Try again')
    expect(screen.getByRole('link', { name: 'Hills' })).toBeInTheDocument()
    await again.give(json({ classes: [classBody({ title: 'Hills' })] }), 1)
    expect(screen.queryByTestId('read-failed')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Sprints' })).toBeNull()
  })
})

describe.each(LISTS)('$name, after a deletion that did not go through or is not known', ({ url }) => {
  const unread = () => firstThen(two, failed)

  async function asked(answer: Handler) {
    await open(url, { 'GET /api/classes': unread(), [`GET /api/classes/${SECOND}`]: failed, [`DELETE /api/classes/${SECOND}`]: answer })
    await press('Delete class Sprints')
    await press('Yes, delete')
  }

  function claimsNothing() {
    expect(screen.queryByText(en['read.stale'])).toBeNull()
    // The rows stay, and are said to be old (#1688).
    expect(within(screen.getByTestId('read-failed')).getByText(en['class.page.newestFailed'])).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sprints', hidden: true })).toBeInTheDocument()
  }

  it.each([
    ['is refused', 409, 'call_may_be_running'],
    ['finds no class', 404, undefined],
  ])('claims nothing when it %s', async (_, status, reason) => {
    await asked(() => json({ detail: { reason } }, status))
    claimsNothing()
  })

  it.each([
    ['is lost', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['gets a server error', () => json({}, 502)],
  ])('claims nothing when the dialog was closed and the delete then %s', async (_, end) => {
    const sent = later()
    await asked(sent.handler)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await settle()
    expect(screen.queryByRole('dialog')).toBeNull()
    await sent.give(end())
    claimsNothing()
  })
})
