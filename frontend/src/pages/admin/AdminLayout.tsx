import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { adminWhoami, getMfaStatus } from '../../api/mfa'
import { ApiError } from '../../api/client'
import { useSession } from '../../auth/SessionContext'
import { TotpEnroll } from '../../components/account/TotpEnroll'
import { MfaPrompt } from '../../components/account/TwoFactor'
import { Card, Notice } from '../../components/forms'
import { Loading } from '../../components/Loading'
import { PageHeading } from '../../components/ui/page-heading'
import { Button } from '../../components/ui/button'
import { UnknownNotice } from '../../components/UnknownNotice'
import { cn } from '../../lib/cn'
import { reloadPage } from '../../lib/reloadPage'
import { Link, useRouter } from '../../router/Router'
import { KeptCodes, NewCodesProvider, useNewCodes } from './newCodes'
import { adminText } from './noAnswerTexts'
import { StepUpProvider } from './StepUp'

type Gate =
  | { state: 'loading' }
  | { state: 'ok'; email: string }
  | { state: 'forbidden' }
  | { state: 'nobody' }
  /** `round`: a new prompt for each look. `unanswered`: the last code had no answer, and the check is still open. */
  | { state: 'mfa'; enrolled: boolean; round: number; unanswered: boolean }
  | { state: 'unavailable' }
  | { state: 'error' }

/** The server's 403 for a non-admin, as a plain page with no admin navigation. */
export function AdminForbidden() {
  return (
    <Card title="Admin">
      <Notice kind="error">Your account is not an admin account.</Notice>
    </Card>
  )
}

const WAITING = { late: adminText('unknown.admin.check.late'), lost: adminText('unknown.admin.check.lost') }

const SECTIONS = [
  { to: '/admin/users', label: 'Users' },
  { to: '/admin/codes', label: 'Codes' },
  { to: '/admin/invite-requests', label: 'Invite requests' },
  { to: '/admin/usage', label: 'Usage' },
  { to: '/admin/jobs', label: 'Jobs' },
  { to: '/admin/abuse', label: 'Abuse' },
  { to: '/admin/audit', label: 'Audit log' },
  { to: '/admin/settings', label: 'Settings' },
  { to: '/admin/mail', label: 'Mail' },
  { to: '/admin/models', label: 'Models' },
] as const

function AdminNav() {
  const { path: pathname } = useRouter()
  return (
    <nav aria-label="Admin" className="mb-6 flex flex-wrap gap-x-1 border-b border-line">
      {SECTIONS.map((section) => {
        const active =
          pathname.startsWith(section.to) || (section.to === '/admin/users' && /^\/admin\/?$/.test(pathname))
        return (
          <Link
            key={section.to}
            to={section.to}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'inline-flex min-h-11 items-center border-b-2 px-4 font-medium no-underline',
              active ? 'border-selected text-text' : 'border-transparent text-muted hover:text-text',
            )}
          >
            {section.label}
          </Link>
        )
      })}
    </nav>
  )
}

/**
 * The admin area's frame (ADR 0011 section 6, ADR 0003 section 7): `GET /api/admin/whoami`
 * first. A non-admin gets the plain 403 page; an admin without TOTP in the last 12 hours gets the
 * code prompt (or enrolment, the first time) and nothing else. The navigation and the pages
 * render only after the server said yes, inside the step-up provider every write goes through.
 * New codes outlive the page behind the code prompt, for the same admin only (`newCodes.tsx`).
 */
export function AdminLayout({ children }: { children: ReactNode }) {
  const [gate, setGate] = useState<Gate>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const newCodes = useNewCodes()
  const { drop } = newCodes
  /** Whom the server let in last: new codes are theirs. */
  const admin = useRef<string | null>(null)
  const { refresh } = useSession()
  /** A code was sent whose answer is lost or late, and the server has not said since where the check stands. */
  const unanswered = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    const load = async (): Promise<Gate> => {
      try {
        return { state: 'ok', email: await adminWhoami(controller.signal) }
      } catch (error) {
        if (error instanceof ApiError && error.status === 403) {
          if (error.reason === 'mfa_required') {
            const status = await getMfaStatus(controller.signal)
            return { state: 'mfa', enrolled: status.totpEnabled, round: attempt, unanswered: unanswered.current }
          }
          return { state: 'forbidden' }
        }
        if (error instanceof ApiError && error.status === 401) return { state: 'nobody' }
        if (error instanceof ApiError && error.status === 503) return { state: 'unavailable' }
        return { state: 'error' }
      }
    }
    load().then(
      (next) => {
        if (controller.signal.aborted) return
        if (next.state === 'forbidden' || next.state === 'nobody') drop()
        if (next.state === 'ok') {
          if (next.email !== admin.current) drop()
          admin.current = next.email
          if (unanswered.current) void refresh() // as after an answer that came
        }
        if (next.state !== 'error' && next.state !== 'unavailable') unanswered.current = false
        setGate(next)
      },
      () => {
        if (!controller.signal.aborted) setGate({ state: 'error' })
      },
    )
    return () => {
      controller.abort()
    }
  }, [attempt, drop, refresh])

  const recheck = useCallback(() => {
    setAttempt((n) => n + 1)
  }, [])

  /** Only a read, so asking is safe; a page loaded again would lose the new codes. */
  const look = useCallback(() => {
    unanswered.current = true
    recheck()
  }, [recheck])

  const forgetLast = useCallback(() => {
    setGate((now) => (now.state === 'mfa' ? { ...now, unanswered: false } : now))
  }, [])

  const kept = newCodes.codes.length > 0 ? <KeptCodes /> : null
  const tryAgain = (
    <button
      className="button"
      type="button"
      onClick={() => {
        setGate({ state: 'loading' })
        recheck()
      }}
    >
      Try again
    </button>
  )

  switch (gate.state) {
    case 'loading':
      return (
        <Card title="Admin">
          <Loading />
        </Card>
      )
    case 'forbidden':
      return <AdminForbidden />
    case 'unavailable':
      return (
        <Card title="Admin">
          <Notice kind="error">The admin area is not available right now.</Notice>
          {kept}
          {tryAgain}
        </Card>
      )
    case 'nobody':
      return (
        <Card title="Admin">
          <Notice kind="error">You are not signed in here any more. Reload the page to go on.</Notice>
          {newCodes.dropped ? (
            <p>The new codes on this page are gone. Disable those you have not copied under Codes, and make new ones.</p>
          ) : null}
          <Button onClick={reloadPage}>Reload the page</Button>
        </Card>
      )
    case 'error':
      return (
        <Card title="Admin">
          <Notice kind="error">Something went wrong. Try again in a moment.</Notice>
          {kept}
          {tryAgain}
        </Card>
      )
    case 'mfa':
      return gate.enrolled ? (
        <Card title="Two-factor check">
          <p>Admins confirm a code from their authenticator app every 12 hours.</p>
          {kept}
          {gate.unanswered ? <UnknownNotice>{[adminText('unknown.admin.check.not')]}</UnknownNotice> : null}
          <MfaPrompt key={gate.round} onVerified={recheck} onLost={look} onSend={forgetLast} waiting={WAITING} />
        </Card>
      ) : (
        <Card title="Set up two-factor">
          <p>Admin accounts need an authenticator app. Set it up now to continue.</p>
          {kept}
          <TotpEnroll onEnrolled={recheck} />
        </Card>
      )
    case 'ok':
      return (
        <StepUpProvider onMfaRequired={recheck}>
          <div className="text-text">
            <PageHeading
              className="mb-4"
              eyebrow="Admin"
              title="Admin"
              intro={`Signed in as admin: ${gate.email}`}
            />
            <AdminNav />
            <NewCodesProvider value={newCodes}>{children}</NewCodesProvider>
          </div>
        </StepUpProvider>
      )
  }
}
