import { useT } from '../../i18n/I18n'
import { LOCALES } from '../../i18n/locales'
import { Link } from '../../router/Router'
import { Button, buttonClass } from '../ui/button'
import { LanguagePicker, LanguagePickerRoom } from '../LanguagePicker'
import { BrandLink } from './BrandLink'
import { SiteLinksNav } from './SiteLinksNav'

// The buttons' horizontal padding, shared with the placeholder so its width cannot drift from theirs.
const SIGN_IN_PADDING = 'px-2 max-[35rem]:text-[0.875rem] sm:px-4'
const SIGN_UP_PADDING = 'px-2 max-[35rem]:text-[0.875rem] sm:px-5'

// Issue 1272: on a phone the controls take two rows at most, in every language. From 23.5rem the brand,
// Sign in and Sign up share the first row and the language picker has the second. Below that they do not
// fit in Swedish: the brand and the picker are first, Sign in and Sign up second. The group of picker and
// buttons has no box of its own up to 35rem (`contents`), so both are neighbours of the brand. Above
// 35rem the group is the right-hand block it always was (one row needs 545 px in Swedish). The
// prerender's room uses the same classes.
const HEADER_ROW = 'mx-auto flex max-w-5xl flex-wrap items-center gap-x-2 gap-y-2 px-4 py-2 max-[35rem]:justify-between sm:gap-x-4'
const CONTROLS = 'ml-auto flex flex-wrap items-center justify-end gap-2 max-[35rem]:contents'
const PICKER = 'flex min-[23.5rem]:max-[35rem]:order-last min-[23.5rem]:max-[35rem]:ml-auto'
const BUTTONS = 'flex flex-wrap items-center justify-end gap-1 max-[23.5rem]:w-full sm:gap-2'

export function SignedOutHeader({ ready, offered }: { ready: boolean; offered: readonly string[] }) {
  const t = useT()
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
              <div className={PICKER}>
                <LanguagePicker offered={offered} />
              </div>
              <nav aria-label={t('shell.nav.account')} className={BUTTONS}>
                <Button asChild variant="ghost" className={SIGN_IN_PADDING}>
                  <Link to="/signin">{t('auth.signIn')}</Link>
                </Button>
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

/**
 * The signed-out nav's room while the session loads, which is also how the prerender writes it
 * (ADR 0030): the same row of controls at the same height, nothing visible and no link, so the
 * page below does not move when the real nav arrives (the takeover gate). A signed-in person never
 * sees sign-in links flash. The two buttons hold their own labels with `visibility: hidden`, in the
 * page's language and with the Button's own classes (`buttonClass`), and the picker's room is the same
 * control, so every width is right without a table of widths.
 */
function NavPlaceholder() {
  const t = useT()
  return (
    <>
      {LOCALES.length > 1 ? (
        <div className={PICKER}>
          <LanguagePickerRoom />
        </div>
      ) : null}
      <div aria-hidden="true" data-testid="nav-placeholder" className={BUTTONS}>
        <span className={`invisible ${buttonClass('ghost', SIGN_IN_PADDING)}`}>{t('auth.signIn')}</span>
        <span className={`invisible ${buttonClass('primary', SIGN_UP_PADDING)}`}>{t('shell.signUp')}</span>
      </div>
    </>
  )
}
