import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_TIMEOUT_MS } from '../../api/deadline'
import { App } from '../../App'
import { I18nProvider } from '../../i18n/I18n'
import { en } from '../../i18n/en'
import { getActiveLocale, LOCALE_STORAGE_KEY } from '../../i18n/locales'
import sv from '../../i18n/sv'
import { loadCatalogue } from '../../i18n/t'
import { fakeApi, reason, type Handler } from '../../test/fakeApi'
import { lost, never, pass, settle } from '../../test/openApp'
import { BASE, CODES, CREDIT, INVITES, PENDING_LOOK, PENDING_PAGE, REQUESTS, USER, USER_PATH, codes, detail, invites, mail, queue, request, settings } from '../../test/adminNoAnswerData'
import { adminText } from './noAnswerTexts'

// ADR 0023 §10: the admin area is English, for an admin whose own language is Swedish too: also what
// shared components, `t` outside a component and the date formats say there.

/** `open` of `openApp.tsx` has no language provider, so there the whole page is English whatever we ask. */
async function open(url: string, routes: Record<string, Handler | object>) {
  fakeApi(routes)
  window.history.replaceState(null, '', url)
  render(
    <I18nProvider>
      <App />
    </I18nProvider>,
  )
  await settle()
}

const named = (name: string) => screen.getAllByRole('button', { name }).at(-1) as HTMLElement
const click = async (name: string) => {
  fireEvent.click(named(name))
  await settle()
}
const notice = () => within(screen.getByTestId('unknown-outcome')).getByRole('alert')
const swedishShell = () => {
  expect(document.documentElement).toHaveAttribute('lang', 'sv')
  expect(screen.getAllByText(sv['shell.nav.classes'] as string).length).toBeGreaterThan(0)
}

beforeAll(async () => {
  await loadCatalogue('sv') // or the page would be English only because Swedish had not arrived
})
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.setItem(LOCALE_STORAGE_KEY, 'sv')
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const userPage = (routes: Record<string, Handler | object>) =>
  open(`/admin/users/${USER}`, { ...BASE, [`GET ${USER_PATH}`]: detail({ ledger: [CREDIT] }), ...routes })

describe('a Swedish admin', () => {
  it('reads an English admin page, with its dates, in a Swedish shell that stays theirs', async () => {
    await userPage({})
    swedishShell()
    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading.closest('[lang]')).toHaveAttribute('lang', 'en')
    expect(document.body).toHaveTextContent('Oct 1, 2026')
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('sv')
    expect(window.location.pathname).toBe(`/admin/users/${USER}`)
    cleanup()
    expect(getActiveLocale()).toBe('sv')
  })

  it.each([
    ['late', never, en['unknown.write.late'].replace('{check}', en['unknown.check'] as string)],
    ['lost', lost, en['unknown.write.lost']],
  ] as [string, Handler, string][])('reads in English what became of a change that is %s', async (_, write, said) => {
    await userPage({ [`POST ${USER_PATH}/disable`]: write })
    await click('Disable account')
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    expect(notice()).toHaveTextContent(said)
    expect(named(en['unknown.check'])).toBeInTheDocument()
    swedishShell()
  })

  it('reads in English that nothing could be looked at', async () => {
    let down = false
    await userPage({
      [`GET ${USER_PATH}`]: () => (down ? reason(500, 'oops') : detail()),
      [`POST ${USER_PATH}/disable`]: (body: unknown, headers: Headers) => {
        down = true
        return lost(body, headers)
      },
    })
    await click('Disable account')
    expect(notice()).toHaveTextContent(en['unknown.write.unread'].replace('{check}', en['unknown.check'] as string))
  })

  it('reads a grant in English', async () => {
    await userPage({ [`POST ${USER_PATH}/entitlements`]: lost })
    await click('Grant')
    swedishShell()
    expect(notice()).toHaveTextContent(adminText('unknown.admin.grant.lost'))
  })

  it('reads a deletion in English, in a dialog that says it is', async () => {
    await userPage({ [`DELETE ${USER_PATH}`]: lost })
    await click('Delete account')
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'rider@example.test' } })
    await click('Delete for good')
    expect(notice()).toHaveTextContent(adminText('unknown.admin.deleteUser.lost'))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('lang', 'en')
    expect(within(dialog).getByRole('button', { name: en['dialog.close'] as string })).toBeInTheDocument()
  })

  it('reads a new code in English', async () => {
    await open('/admin/codes', { ...BASE, [`GET ${INVITES}`]: invites(), [`GET ${CODES}`]: codes(), 'POST /api/admin/invites': lost })
    await click('Create invite')
    expect(notice()).toHaveTextContent(adminText('unknown.admin.invite.not.lost'))
    expect(named(en['unknown.check'])).toBeInTheDocument()
  })

  const requests = (routes: Record<string, Handler>) => {
    const waiting = queue(request('r1', 'eve@example.test'))
    return open('/admin/invite-requests', {
      ...BASE, 'GET /api/admin/settings': settings(), [`GET ${PENDING_PAGE}`]: waiting, [`GET ${PENDING_LOOK}`]: waiting, ...routes,
    })
  }

  it('reads an approval in English', async () => {
    await requests({ [`POST ${REQUESTS}/r1/approve`]: lost })
    await click('Approve')
    await click('Approve and create code')
    expect(notice()).toHaveTextContent(adminText('unknown.admin.approve.not.lost', { email: 'eve@example.test' }))
  })

  it('reads a decline in English', async () => {
    await requests({ [`POST ${REQUESTS}/r1/decline`]: lost })
    await click('Decline')
    await click('Yes, decline')
    expect(notice()).toHaveTextContent(adminText('unknown.admin.declined.lost'))
  })

  it('reads a test mail in English', async () => {
    await open('/admin/mail', { ...BASE, 'GET /api/admin/mail': mail(), 'POST /api/admin/mail/weekly_news/test': lost })
    await click('Send test to me')
    expect(notice()).toHaveTextContent(adminText('unknown.admin.testMail.lost'))
  })

  it.each([
    ['that the server fails', () => reason(500, 'oops'), en['error.server']],
    ['that gets no answer', never, en['error.noAnswer']],
  ] as [string, Handler, string][])('reads a read %s in English', async (_, read, said) => {
    await open('/admin/users', { ...BASE, 'GET /api/admin/users?offset=0&limit=50': read })
    await pass(ANSWER_TIMEOUT_MS)
    await settle()
    swedishShell()
    expect(screen.getByRole('alert')).toHaveTextContent(said)
  })
})
