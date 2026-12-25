import { LegalFooter } from '../../pages/legal/LegalFooter'
import { CircleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { logout } from '../../api/auth'
import { useSession } from '../../auth/SessionContext'
import { useT } from '../../i18n/I18n'
import { useLayout } from '../../hooks/useLayout'
import { forgetExample } from '../../lib/exampleHandoff'
import { useRouter } from '../../router/Router'
import { useAction } from '../forms'
import { SessionUnread } from '../SessionUnread'
import { AvatarMenu } from './AvatarMenu'
import { PhoneSignInNotice } from './PhoneSignInNotice'
import { BrandLink } from './BrandLink'
import { useBottomTaken } from './bottomBar'
import { FocusHeader } from './FocusHeader'
import { FooterLanguage, SignedOutHeader } from './SignedOutHeader'
import { TabBar } from './TabBar'
import { TopBar } from './TopBar'
import { isFocusRoute } from './navItems'

interface FrameProps {
  top: ReactNode
  mainClass: string
  alert: ReactNode
  bottom?: ReactNode
  /** The footer's language choice, signed out only. */
  language?: ReactNode
  children: ReactNode
}

/**
 * Every layout renders through this one structure (root, top, main, bottom), so the page in
 * main keeps its state when the session arrives or the width changes: a mail-link page reads and
 * strips its token once and must not be mounted again.
 */
function Frame({ top, mainClass, alert, bottom, language, children }: FrameProps) {
  const t = useT()
  return (
    <div>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-action focus:px-5 focus:py-3 focus:font-medium focus:text-on-action focus:no-underline"
      >
        {t('shell.skip')}
      </a>
      {top}
      <main id="main-content" tabIndex={-1} className={mainClass}>
        <div className="mx-auto max-w-5xl">
          {alert}
          {children}
          <LegalFooter language={language} />
        </div>
      </main>
      {bottom}
    </div>
  )
}

/** The page frame: signed out, a plain header; signed in, the navigation for the width (ADR 0013 section 4). */
export function AppShell({ children }: { children: ReactNode }) {
  const { status, session, refresh, ended } = useSession()
  const { path: pathname, navigate } = useRouter()
  const layout = useLayout()
  const bottomTaken = useBottomTaken()
  const t = useT()
  const action = useAction()

  if (status !== 'ready' || session === null || !session.authenticated) {
    const ready = status === 'ready' && session !== null
    const offered = session?.locales ?? []
    return (
      <Frame
        top={
          <SignedOutHeader ready={ready} offered={offered} />
        }
        language={<FooterLanguage ready={ready} offered={offered} />}
        mainClass="app-main"
        alert={status === 'error' ? <SessionUnread /> : null}
      >
        {children}
      </Frame>
    )
  }

  const email = session.user?.email ?? ''
  const signOut = () => {
    void action.run(async () => {
      await logout()
      // A kept example slug belongs to the browser, not the account: the next person must not inherit it.
      forgetExample()
      ended()
      navigate('/signin')
      void refresh()
    })
  }
  const alert = (
    <>
      <PhoneSignInNotice busy={action.busy} onSignOut={signOut} />
      {action.error ? (
        <p role="alert" className="m-0 mb-4 flex items-start gap-3 rounded-md border-[3px] border-solid border-text px-4 py-3 font-semibold">
          <CircleAlert aria-hidden="true" size={20} className="mt-0.5 shrink-0" />
          {action.error}
        </p>
      ) : null}
    </>
  )

  if (isFocusRoute(pathname)) {
    return (
      <Frame
        top={
          <FocusHeader label={pathname.startsWith('/jobs/') ? t('shell.backHome') : t('shell.close')} />
        }
        mainClass="app-main"
        alert={alert}
      >
        {children}
      </Frame>
    )
  }

  const menu = (
    <AvatarMenu
      email={email}
      isAdmin={session.user?.role === 'admin' || session.session?.adminPendingMfa === true}
      busy={action.busy}
      onSignOut={signOut}
    />
  )

  if (layout === 'phone') {
    return (
      <Frame
        top={
          <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-bg px-4 py-2">
            <BrandLink />
            {menu}
          </header>
        }
        mainClass={bottomTaken ? 'px-4 pt-6 pb-8' : 'px-4 pt-6 pb-28'}
        alert={alert}
        bottom={bottomTaken ? null : <TabBar pathname={pathname} />}
      >
        {children}
      </Frame>
    )
  }

  return (
    <Frame top={<TopBar pathname={pathname} menu={menu} />} mainClass="min-w-0 px-6 py-8" alert={alert}>
      {children}
    </Frame>
  )
}
