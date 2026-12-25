import { useCallback, useEffect, useState } from 'react'
import { adminError, dollars, getUser, type UserDetail as Detail } from '../../api/admin'
import { disableUser, enableUser, revokeEntitlement } from '../../api/adminUserWrites'
import type { Listener } from '../../api/deadline'
import { Notice, Section } from '../../components/forms'
import { Button } from '../../components/ui/button'
import { Chip } from '../../components/ui/chip'
import { WriteUnknown } from '../../components/WriteUnknown'
import { Link } from '../../router/Router'
import { dayOf, sourceLabel } from './format'
import { Credits } from './Credits'
import { DeleteUser } from './DeleteUser'
import { Grant } from './Grant'
import { isReason, useMfaRequired } from './StepUp'
import { useAdminChange } from './useAdminChange'

/**
 * One user (ADR 0011 section 6): plan and usage, entitlements with grant and revoke, the credit
 * ledger of the last three periods, connection status only, disable or enable, and delete with
 * the email typed to confirm. Disable and delete are not offered for an admin (the server
 * refuses them with 409 `target_is_admin` anyway). The credits and their refund are `Credits`.
 */
export function UserDetail({ userId }: { userId: string }) {
  const onMfaRequired = useMfaRequired()
  const [user, setUser] = useState<Detail | null>(null)
  const [missing, setMissing] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [round, setRound] = useState(0)
  const readUser = () => getUser(userId)
  const status = useAdminChange({ read: readUser, show: setUser })
  const revoke = useAdminChange({ read: readUser, show: setUser })

  useEffect(() => {
    const controller = new AbortController()
    getUser(userId, controller.signal).then(
      (found) => {
        setLoadError(null)
        setUser(found)
      },
      (caught: unknown) => {
        if (controller.signal.aborted) return
        if (isReason(caught, 403, 'mfa_required')) onMfaRequired()
        else if (isReason(caught, 404, 'not_found')) setMissing(true)
        else setLoadError(adminError(caught))
      },
    )
    return () => {
      controller.abort()
    }
  }, [userId, round, onMfaRequired])

  const reload = useCallback(() => {
    setRound((n) => n + 1)
  }, [])

  const change = (
    action: typeof status,
    about: string,
    task: (listener: Listener) => Promise<void>,
    went: (seen: Detail) => boolean,
    already?: (error: unknown, doubt: boolean) => boolean,
  ) => {
    void action.send(task, { about, went, already, done: reload }).then((sent) => {
      if (sent === 'refused') reload() // the page may be out of date
    })
  }

  if (missing) {
    return (
      <p>
        There is no such user. <Link to="/admin/users">Back to users</Link>
      </p>
    )
  }
  if (user === null) return loadError !== null ? <Notice kind="error">{loadError}</Notice> : <p>Loading</p>

  const isAdmin = user.role === 'admin'
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0">
        <Link to="/admin/users">All users</Link>
      </p>
      <Section title={user.email}>
        <p>
          {isAdmin ? <Chip>admin</Chip> : null}{' '}
          {user.disabledAt !== null ? <Chip tone="bad">disabled since {dayOf(user.disabledAt)}</Chip> : null}
        </p>
        <p data-testid="admin-user-plan">
          Plan: <strong>{user.plan.name}</strong>
          {sourceLabel(user.plan.source)}
          {user.plan.endsAt !== null ? `, until ${dayOf(user.plan.endsAt)}` : ''}
          {user.features.length > 0 ? `. Features: ${user.features.join(', ')}` : ''}
        </p>
        <p>
          {user.classesHeld} of {user.classesLimit} classes this month, {dollars(user.costMicros)} model cost. Joined{' '}
          {dayOf(user.createdAt)}.
        </p>
        {status.error !== null ? <Notice kind="error">{status.error}</Notice> : null}
        <WriteUnknown write={status} />
        {isAdmin ? (
          <p className="text-muted">Admins can only be disabled or deleted from the command line.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {user.disabledAt === null ? (
              <Button
                variant="secondary"
                disabled={status.busy}
                onClick={() => {
                  change(status, 'disable', (l) => disableUser(user.id, l), (seen) => seen.disabledAt !== null)
                }}
              >
                Disable account
              </Button>
            ) : (
              <Button
                variant="secondary"
                disabled={status.busy}
                onClick={() => {
                  change(status, 'enable', (l) => enableUser(user.id, l), (seen) => seen.disabledAt === null)
                }}
              >
                Enable account
              </Button>
            )}
            <DeleteUser email={user.email} userId={user.id} />
          </div>
        )}
      </Section>
      <Section title="Entitlements">
        <Grant userId={user.id} entitlements={user.entitlements} onGranted={reload} onSeen={setUser} />
        {revoke.error !== null ? <Notice kind="error">{revoke.error}</Notice> : null}
        <WriteUnknown write={revoke} />
        {user.entitlements.length === 0 ? <p className="text-muted">None.</p> : null}
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {user.entitlements.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2">
              <Chip tone={item.active ? 'ok' : 'neutral'}>{item.active ? 'active' : item.revokedAt !== null ? 'revoked' : 'inactive'}</Chip>
              <span>
                {item.planId ?? 'features only'}
                {item.features.length > 0 ? ` + ${item.features.join(', ')}` : ''} ({item.source}), from{' '}
                {dayOf(item.startsAt)}
                {item.endsAt !== null ? ` to ${dayOf(item.endsAt)}` : ', no end'}
                {item.note !== null ? `: ${item.note}` : ''}
              </span>
              {item.revokedAt === null ? (
                <Button
                  variant="ghost"
                  disabled={revoke.busy}
                  onClick={() => {
                    change(
                      revoke,
                      item.id,
                      (l) => revokeEntitlement(user.id, item.id, l),
                      (seen) => seen.entitlements.some((e) => e.id === item.id && e.revokedAt !== null),
                      // Revoked already: by the earlier send of this, for all the page knows.
                      (error, doubt) => doubt && isReason(error, 409, 'already_revoked'),
                    )
                  }}
                >
                  Revoke
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>
      <Credits userId={user.id} ledger={user.ledger} onChanged={reload} />
      <Section title="Connections">
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {user.connections.map((item) => (
            <li key={item.provider}>
              <strong>{item.provider}</strong>: {item.status.replace(/_/g, ' ')}
              {item.lastError !== null ? `, last error ${item.lastError}` : ''}
              {item.lastUsedAt !== null ? `, last used ${dayOf(item.lastUsedAt)}` : ''}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  )
}
