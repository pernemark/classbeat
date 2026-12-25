import { screen, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '../../i18n/I18n'
import { fakeApi } from '../../test/fakeApi'
import { setWidth } from '../../test/layout'
import { renderAt } from '../../test/render'
import { App } from '../../App'

// Issue 1272 and ADR 0043: the signed-out header is one row. On a phone the language picker is at the foot
// of the page. jsdom has no layout, so this keeps the shape the browser check
// (e2e/tests/signed-out-header-phone.spec.ts, which counts the rows) depends on.

const PHONE = 'max-[35rem]:'

describe('the signed-out header on a phone', () => {
  it('holds only the brand, Sign in and Sign up: the language picker is in the footer, with a globe', async () => {
    setWidth(390)
    fakeApi({ 'GET /api/auth/session': { authenticated: false, csrf_token: 'x', locales: ['en', 'sv', 'da'] } })
    renderAt('/')
    const banner = screen.getByRole('banner')
    const nav = await within(banner).findByRole('navigation', { name: 'Account' })
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Sign in', 'Sign up'])
    expect(within(banner).queryByRole('combobox')).toBeNull()
    const picker = within(screen.getByRole('contentinfo')).getByRole('combobox', { name: 'Language' })
    expect(within(picker).getAllByRole('option').map((o) => o.textContent)).toEqual(['English', 'Svenska', 'Dansk'])
    expect(picker.parentElement?.querySelector('svg')).not.toBeNull()
  })

  it('keeps the account nav and the hidden room in step, so the page does not move when the nav arrives', () => {
    const html = renderToString(
      <I18nProvider initial="en">
        <App initialLocation={{ pathname: '/en', search: '' }} />
      </I18nProvider>,
    )
    const header = /<header[\s\S]*?<\/header>/.exec(html)?.[0] ?? ''
    const room = /<div aria-hidden="true" data-testid="nav-placeholder" class="([^"]*)"/.exec(header)?.[1] ?? ''
    expect(room).toContain('gap-1')
    // the header's picker room is for a wide screen, the footer's for a phone
    expect(header).toContain(`flex ${PHONE}hidden`)
    expect(/<footer[\s\S]*?<\/footer>/.exec(html)?.[0]).toContain('data-testid="picker-placeholder"')
    // the picker's room is named, so the takeover gate masks it as it masks the real picker
    // (e2e/tests/public-takeover-visual.ts); outside the nav's room it would be compared pixel by pixel
    expect(header).toContain('data-testid="picker-placeholder"')
    // the group around it is the same one the real controls sit in
    expect(header).toContain('ml-auto flex flex-wrap items-center justify-end gap-2')
  })
})
