import { LegalFooter } from '../../pages/legal/LegalFooter'
import type { ReactNode } from 'react'
import { useSession } from '../../auth/SessionContext'
import { DeletionContext, useDeletionFlow } from '../../auth/useDeletion'
import { SignOutContext, useSignOut, useSignOutFlow } from '../../auth/useSignOut'
import { useT } from '../../i18n/I18n'
import { useLayout } from '../../hooks/useLayout'
import { useRouter } from '../../router/Router'
import { SessionUnread } from '../SessionUnread'
import { AvatarMenu } from './AvatarMenu'
import { PhoneSignInNotice } from './PhoneSignInNotice'
import { BrandLink } from './BrandLink'
import { DeletionNotice } from './DeletionNotice'
import { useBottomTaken } from './bottomBar'
import { FocusHeader } from './FocusHeader'
import { FooterLanguage, SignedOutHeader } from './SignedOutHeader'
import { SignOutNotice } from './SignOutNotice'
import { TabBar } from './TabBar'
import { TopBar } from './TopBar'
import { isFocusRoute } from './navItems'
import { SlowWrite } from '../Loading'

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
      <SlowWrite className="pointer-events-none fixed inset-x-0 top-0 z-30 border-b border-line bg-bg px-4 py-1 text-center text-sm" />
    </div>
  )
}

/** The page frame: signed out, a plain header; signed in, the navigation for the width (ADR 0013 section 4). */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <SignOutContext value={useSignOutFlow()}>
      <DeletionContext value={useDeletionFlow()}>
        <Shell>{children}</Shell>
      </DeletionContext>
    </SignOutContext>
  )
}

function Shell({ children }: { children: ReactNode }) {
  const { status, session } = useSession()
  const { path: pathname } = useRouter()
  const layout = useLayout()
  const bottomTaken = useBottomTaken()
  const t = useT()
  const { busy, signOut } = useSignOut()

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
        alert={
          <>
            <SignOutNotice />
            <DeletionNotice />
            {status === 'error' ? <SessionUnread /> : null}
          </>
        }
      >
        {children}
      </Frame>
    )
  }

  const email = session.user?.email ?? ''
  const signOutHere = () => {
    signOut(false)
  }
  const alert = (
    <>
      <PhoneSignInNotice busy={busy} onSignOut={signOutHere} />
      <SignOutNotice />
      <DeletionNotice />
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
      busy={busy}
      onSignOut={signOutHere}
    />
  )

  if (layout === 'phone') {
    return (
      <Frame
        top={
          <header className="sticky top-0 z-20 flex items-center justify-between gap-[12px] border-b border-line bg-bg px-[min(1rem,16px)] py-2">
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
