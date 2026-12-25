import { Globe } from 'lucide-react'
import { usePickerInHeader } from '../../hooks/useLayout'
import { useT } from '../../i18n/I18n'
import { LOCALES } from '../../i18n/locales'
import { Link } from '../../router/Router'
import { Button } from '../ui/button'
import { LanguagePicker, offeredLanguages } from '../LanguagePicker'
import { BrandLink } from './BrandLink'
import { SiteLinksNav } from './SiteLinksNav'

// The buttons' horizontal padding, shared with the placeholder so its width cannot drift from theirs.
const SIGN_IN_PADDING = 'px-2 max-[35rem]:text-[0.875rem] max-[23.5rem]:px-1 max-[23.5rem]:text-[0.8125rem] sm:px-4'
const SIGN_UP_PADDING = 'px-2 max-[35rem]:text-[0.875rem] max-[23.5rem]:px-1 max-[23.5rem]:text-[0.8125rem] sm:px-5'
// The Button's type size: the placeholder must measure its labels at the same size, or the row's width
// (and where a narrow phone wraps it) differs between the prerender and the client.
const BUTTON_TEXT = 'text-[0.9375rem] font-semibold'

// Issue 1272 and ADR 0043: the header is one row. From 35rem the language picker is in it; on a phone the
// picker is at the foot of the page (`FooterLanguage`), so the brand, Sign in and Sign up share the row.
// The prerender's room uses the same classes.
// Below 376 px the brand and both buttons are a size smaller, so that Swedish still fits one row at 320.
const HEADER_ROW =
  'mx-auto flex max-w-5xl flex-wrap items-center gap-x-2 gap-y-2 px-4 py-2 sm:gap-x-4 max-[23.5rem]:gap-x-1 max-[23.5rem]:px-3 max-[23.5rem]:[&_.brand-link]:gap-1.5 max-[23.5rem]:[&_.brand-link>span]:text-[1.125rem]!'
const CONTROLS = 'ml-auto flex flex-wrap items-center justify-end gap-2'
const PICKER = 'flex max-[35rem]:hidden'
const BUTTONS = 'flex flex-wrap items-center justify-end gap-1 sm:gap-2'

export function SignedOutHeader({ ready, offered }: { ready: boolean; offered: readonly string[] }) {
  const t = useT()
  const pickerHere = usePickerInHeader()
  return (
    <header className="border-b border-line bg-surface">
      <div className={HEADER_ROW}>
        <BrandLink />
        {/* From sm up only: on a phone the footer carries these links, so the header row (brand and
            account controls) is the one it always was and cannot shift when the nav arrives (takeover gate). */}
        <SiteLinksNav className="hidden flex-wrap gap-x-1 sm:flex" />
        <div className={CONTROLS}>
          {ready ? (
            <>
              {pickerHere ? <LanguagePicker offered={offered} /> : null}
              <nav aria-label={t('shell.nav.account')} className={BUTTONS}>
                <Button asChild variant="ghost" className={SIGN_IN_PADDING}>
                  <Link to="/signin">{t('auth.signIn')}</Link>
                </Button>
                {/* Flat heat: the glow would spill below the header and the prerender placeholder cannot carry it (takeover gate). */}
                <Button asChild variant="primary" className={SIGN_UP_PADDING}>
                  <Link to="/signup">{t('shell.signUp')}</Link>
                </Button>
              </nav>
            </>
          ) : (
            <NavPlaceholder />
          )}
        </div>
      </div>
    </header>
  )
}

function PickerRoom() {
  return <span aria-hidden="true" data-testid="picker-placeholder" className="inline-block h-11 w-[6.75rem] rounded-md" />
}

/**
 * The language choice of a signed-out phone, in the footer: a globe, and each language in its own name,
 * so that someone who cannot read the page finds it. While the session loads it holds the same room.
 */
export function FooterLanguage({ ready, offered }: { ready: boolean; offered: readonly string[] }) {
  const inHeader = usePickerInHeader()
  if (ready ? inHeader || offeredLanguages(offered).length < 2 : LOCALES.length < 2) return null
  return (
    <div className="mb-3 flex items-center gap-2 min-[35rem]:hidden">
      <Globe aria-hidden="true" size={20} className="shrink-0" />
      {ready ? <LanguagePicker offered={offered} /> : <PickerRoom />}
    </div>
  )
}

/**
 * The signed-out nav's room while the session loads, which is also how the prerender writes it
 * (ADR 0030): the same row of controls at the same height, nothing visible and no link, so the
 * page below does not move when the real nav arrives (the takeover gate). A signed-in person never
 * sees sign-in links flash. The two buttons hold their own labels with `visibility: hidden`, in the
 * page's language and with the buttons' padding, so their width is right in every language without
 * a table of widths.
 */
function NavPlaceholder() {
  const t = useT()
  return (
    <>
      {LOCALES.length > 1 ? (
        <div className={PICKER}>
          <PickerRoom />
        </div>
      ) : null}
      <div aria-hidden="true" data-testid="nav-placeholder" className={BUTTONS}>
        <span className={`invisible inline-flex min-h-11 items-center ${SIGN_IN_PADDING} ${BUTTON_TEXT}`}>{t('auth.signIn')}</span>
        <span className={`invisible inline-flex min-h-11 items-center ${SIGN_UP_PADDING} ${BUTTON_TEXT}`}>{t('shell.signUp')}</span>
      </div>
    </>
  )
}
