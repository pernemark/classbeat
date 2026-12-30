"""Replacing a session's token (ADR 0003 section 3): the rotation after a re-authentication, an MFA
verification or a step-up. The caller holds the user row lock (``userlock``) and sets the cookie
only after its commit. Split out of ``sessions`` on touch (#1695).
"""

from sqlalchemy import delete, func, insert
from sqlalchemy.ext.asyncio import AsyncSession

from classbeat.auth.anomaly import ClientMark, Peerless, RequestMark
from classbeat.auth.keys import new_token, token_hash
from classbeat.auth.replaced_tokens import earlier_tokens, remember_rotated
from classbeat.auth.sessions import (
    IssuedSession,
    SessionGone,
    SessionInfo,
    remaining_seconds,
    truncated_agent,
)
from classbeat.auth.tables import sessions


async def rotate_session(
    db: AsyncSession,
    info: SessionInfo,
    *,
    reauth: bool = False,
    mfa: bool = False,
    stepup: bool = False,
    user_agent: str | None = None,
    ip: str | None = None,
    mark: RequestMark | None,
) -> IssuedSession:
    """After MFA verification or re-authentication: a new token in a new row, the old row
    deleted, ``expires_at`` unchanged, ``mfa_at``, ``reauth_at`` and ``stepup_at`` carried over
    unless this rotation sets them. No grace period: the old token is dead at once.
    Its hash is kept for a short time, only so that a sign-out or sign-in sent with it ends the new
    session (``replaced_tokens``, #1695).

    The rotating request proved the user again, so the new row takes its client ``mark`` and no
    longer counts as seen from a new location (#632). Without a mark the old one is kept. A
    ``Peerless`` rotation (#1023) keeps the old row's mark, address, ``User-Agent``, flag and times
    and sets none of ``reauth``, ``mfa`` or ``stepup``: the old mark would vouch for them."""
    earlier = await earlier_tokens(db, sessions.c.id == info.id)
    old = (
        await db.execute(
            delete(sessions)
            .where(sessions.c.id == info.id, sessions.c.user_id == info.user_id)
            .returning(
                sessions.c.token_hash,
                sessions.c.created_at,
                sessions.c.expires_at,
                sessions.c.reauth_at,
                sessions.c.mfa_at,
                sessions.c.stepup_at,
                sessions.c.user_agent,
                sessions.c.ip,
                sessions.c.seen_ip_hash,
                sessions.c.seen_agent,
                sessions.c.location_changed_at,
                sessions.c.location_event_at,
            )
        )
    ).first()
    if old is None:
        raise SessionGone
    peerless = isinstance(mark, Peerless)
    marked = mark if isinstance(mark, ClientMark) else None
    reauth, mfa, stepup = (False, False, False) if peerless else (reauth, mfa, stepup)
    proved = reauth or mfa or stepup
    token = new_token()
    row = (
        await db.execute(
            insert(sessions)
            .values(
                user_id=info.user_id,
                token_hash=token_hash(token),
                created_at=old.created_at,
                expires_at=old.expires_at,
                reauth_at=func.now() if reauth else old.reauth_at,
                mfa_at=func.now() if mfa else old.mfa_at,
                stepup_at=func.now() if stepup else old.stepup_at,
                user_agent=old.user_agent
                if peerless
                else truncated_agent(user_agent) or old.user_agent,
                ip=old.ip if peerless else ip or old.ip,
                seen_ip_hash=marked.ip_hash if marked else old.seen_ip_hash,
                seen_agent=marked.agent if marked else old.seen_agent,
                location_changed_at=None if proved and marked else old.location_changed_at,
                location_event_at=old.location_event_at,  # the event interval runs on
            )
            .returning(sessions.c.id, sessions.c.expires_at, remaining_seconds())
        )
    ).one()
    await remember_rotated(db, old.token_hash, earlier, row.id)
    return IssuedSession(row.id, token, row.expires_at, max(int(row.remaining), 0))
