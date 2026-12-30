"""``/api/auth/mfa`` and ``/api/auth/reauth/totp``: TOTP, step-up and recovery codes.

ADR 0003 sections 6 and 7. Every code attempt first takes its rate-limit slots (5 per 5 minutes
per account and IP, section 9) and is refused above the limit before any code is checked. A
wrong or replayed code writes ``mfa_failed``; the fifth in an hour mails the user. Each success
rotates the session in the transaction that takes the code or stores the TOTP (#1622): a failure
leaves the code unspent, two-factor as it was and the old session without new rights. Wrong codes
answer 400 ``invalid_code`` (403 stays reserved for "you lack the level": ``reauth_required``,
``stepup_required``, ``mfa_required``).
"""

from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from classbeat.auth import mfa, totp
from classbeat.auth.cookies import set_session_cookie
from classbeat.auth.deps import (
    current_session,
    request_client_mark,
    request_ip,
    require_recent_auth,
    require_stepup,
    require_user,
)
from classbeat.auth.events import record_event
from classbeat.auth.flowtools import give_back_after_commit
from classbeat.auth.keys import Keys
from classbeat.auth.mfa_schema import (
    CodeIn,
    ConfirmIn,
    EnrollmentStart,
    MfaStatus,
    RecoveryCodes,
)
from classbeat.auth.notices import notify_mfa_failures, notify_totp_enrolled
from classbeat.auth.ratelimit import RateLimited, RateLimiter, mfa_buckets
from classbeat.auth.session_rotation import rotate_session
from classbeat.auth.sessions import (
    IssuedSession,
    SessionGone,
    SessionInfo,
    clear_mfa,
    revoke_user_sessions,
)
from classbeat.auth.totp_keys import TotpUnreadable
from classbeat.auth.userlock import lock_user
from classbeat.context import UserContext
from classbeat.crypto.keks import KeyRing
from classbeat.db import system_session
from classbeat.emails.notices import happened, queue

router = APIRouter(prefix="/api/auth", tags=["mfa"])

Info = Annotated[SessionInfo | None, Depends(current_session)]


def _refuse(status: int, reason: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"reason": reason})


def _factory(request: Request) -> async_sessionmaker[AsyncSession]:
    return request.app.state.session_factory


def _keys(request: Request) -> Keys:
    return request.app.state.keys


def _ring(request: Request) -> KeyRing:
    return request.app.state.keyring


def _session(info: SessionInfo | None) -> SessionInfo:
    if info is None:  # unreachable behind require_user; keeps the type checker honest
        raise _refuse(401, "not_authenticated")
    return info


def _invalid_code(background: BackgroundTasks) -> JSONResponse:
    """400 ``invalid_code``. A response, not an exception, so that the mail queued in
    ``background`` still goes out (an ``HTTPException`` drops background tasks)."""
    return JSONResponse(
        {"detail": {"reason": "invalid_code"}}, status_code=400, background=background
    )


def _need_totp(info: SessionInfo) -> None:
    if not info.totp_enabled:
        raise _refuse(409, "totp_not_enabled")


async def _reserve(request: Request, info: SessionInfo):
    """Take the MFA rate-limit slots of this attempt, or raise ``RateLimited`` (429)."""
    limiter: RateLimiter = request.app.state.limiter
    attempt = await limiter.begin(mfa_buckets(str(info.user_id), request_ip(request)))
    if not attempt.allowed:
        raise RateLimited(attempt.retry_after)
    return attempt


async def _lock(db: AsyncSession, info: SessionInfo) -> None:
    """The first lock of every rotation (#639, ADR 0019 section 6). No account: no session."""
    if await lock_user(db, info.user_id) is None:
        raise SessionGone


async def _rotate(
    db: AsyncSession, request: Request, info: SessionInfo, **flags: bool
) -> IssuedSession:
    """Rotate the session in the caller's transaction, under ``_lock``. Set the cookie only after
    the commit. ``SessionGone`` (revoked or rotated meanwhile) rolls the caller's change back."""
    ip = request_ip(request)
    return await rotate_session(
        db,
        info,
        user_agent=request.headers.get("user-agent"),
        ip=ip,
        mark=request_client_mark(request, ip),
        **flags,
    )


@router.get("/mfa")
async def status(
    request: Request, ctx: Annotated[UserContext, Depends(require_user)], info: Info
) -> MfaStatus:
    async with system_session(_factory(request)) as db:
        left = await mfa.recovery_codes_left(db, ctx.user_id)
    return MfaStatus(totp_enabled=_session(info).totp_enabled, recovery_codes_left=left)


@router.post("/mfa/totp/start")
async def start_enrollment(
    request: Request, ctx: Annotated[UserContext, Depends(require_recent_auth)], info: Info
) -> EnrollmentStart:
    """Recent auth (and step-up when a TOTP already exists, which this would replace). Nothing
    is stored until ``confirm``."""
    secret = totp.new_secret()
    uri = totp.provisioning_uri(secret, _session(info).email)
    async with system_session(_factory(request)) as db:
        generation = await mfa.current_generation(db, ctx.user_id)
    return EnrollmentStart(
        secret=secret,
        otpauth_uri=uri,
        qr_svg=totp.qr_svg(uri),
        pending=mfa.seal_pending(_keys(request), ctx.user_id, secret, generation),
    )


@router.post("/mfa/totp/confirm", response_model=RecoveryCodes)
async def confirm_enrollment(
    body: ConfirmIn,
    request: Request,
    response: Response,
    background: BackgroundTasks,
    ctx: Annotated[UserContext, Depends(require_recent_auth)],
    info: Info,
) -> RecoveryCodes | JSONResponse:
    """One valid code for the new secret confirms it. Shows the recovery codes once, mails the
    user, and the session counts as having passed TOTP and step-up. The TOTP, its codes and the
    new session are one commit (#1622): never two-factor on with nobody told the codes."""
    session = _session(info)
    attempt = await _reserve(request, session)
    pending = mfa.open_pending(_keys(request), ctx.user_id, body.pending)
    enrolled: tuple[list[str], IssuedSession] | None = None
    mail = False
    try:
        async with system_session(_factory(request)) as db:
            await _lock(db, session)
            codes: list[str] | None = None
            if pending is not None:
                secret, generation = pending
                # The step-up rule was applied for the TOTP state the session saw; the blob must
                # have been started against the same state.
                if (generation != mfa.NO_TOTP) != session.totp_enabled:
                    raise mfa.EnrollmentConflict
                codes = await mfa.confirm_enrollment(
                    db, _keys(request), _ring(request), ctx.user_id, secret, generation, body.code
                )
            if codes is None:
                mail = await mfa.record_failure(db, ctx.user_id, request_ip(request), "enroll")
            else:
                kind = "totp_replaced" if session.totp_enabled else "totp_enrolled"
                await record_event(db, kind, user_id=ctx.user_id, ip=request_ip(request))
                enrolled = codes, await _rotate(db, request, session, mfa=True, stepup=True)
    except mfa.EnrollmentConflict:
        raise _refuse(409, "totp_changed") from None
    except SessionGone:
        raise _refuse(401, "not_authenticated") from None  # rolled back: nothing was turned on
    if enrolled is None:
        if mail:
            background.add_task(notify_mfa_failures, session.user_id, session.email)
        return _invalid_code(background)
    # Committed: the mail and the cookie go out, whatever happens to the slots.
    background.add_task(notify_totp_enrolled, session.user_id, session.email)
    await give_back_after_commit(attempt.succeed())
    recovery_codes, issued = enrolled
    set_session_cookie(response, issued)
    return RecoveryCodes(recovery_codes=recovery_codes)


@router.delete("/mfa/totp", status_code=204)
async def remove_totp(
    request: Request,
    background: BackgroundTasks,
    ctx: Annotated[UserContext, Depends(require_stepup)],
    info: Info,
) -> None:
    """Removing TOTP needs step-up: a password-only re-auth is not enough."""
    session = _session(info)
    _need_totp(session)
    async with system_session(_factory(request)) as db:
        # First, as every revoke (#675, ADR 0019 section 6): a sign-in in flight commits first
        # and loses its session below, instead of keeping it past "sign out the others".
        await lock_user(db, ctx.user_id)
        removed = await mfa.remove_totp(db, ctx.user_id)
        await clear_mfa(db, session.id)
        await revoke_user_sessions(db, ctx.user_id, except_id=session.id)
        await record_event(db, "totp_removed", user_id=ctx.user_id, ip=request_ip(request))
    # A parallel request that removed it first already mailed: one mail per change.
    if removed:
        queue(background, request, happened("totp_removed", session.email, ctx.user_id))


@router.post("/mfa/recovery-codes")
async def regenerate_recovery_codes(
    request: Request, ctx: Annotated[UserContext, Depends(require_stepup)], info: Info
) -> RecoveryCodes:
    _need_totp(_session(info))
    async with system_session(_factory(request)) as db:
        codes = await mfa.regenerate_recovery_codes(db, _keys(request), ctx.user_id)
        if codes is None:
            raise _refuse(409, "totp_not_enabled")
        await record_event(
            db, "recovery_codes_regenerated", user_id=ctx.user_id, ip=request_ip(request)
        )
    return RecoveryCodes(recovery_codes=codes)


async def _second_factor_endpoint(
    body: CodeIn,
    request: Request,
    response: Response,
    background: BackgroundTasks,
    info: SessionInfo | None,
    purpose: str,
    **flags: bool,
) -> dict[str, Any] | JSONResponse:
    """A TOTP or recovery code, rate limited, for a session with ``flags`` set."""
    session = _session(info)
    _need_totp(session)
    attempt = await _reserve(request, session)
    issued: IssuedSession | None = None
    mail = False
    try:
        async with system_session(_factory(request)) as db:
            await _lock(db, session)
            try:
                method = await mfa.check_second_factor(
                    db, _keys(request), _ring(request), session.user_id, body.code
                )
            except TotpUnreadable as error:
                # Fails closed with the generic error; not an mfa_failed (ADR 0004 section 2).
                ip = request_ip(request)
                await record_event(db, error.kind, user_id=session.user_id, ip=ip)
            else:
                if method is None:
                    mail = await mfa.record_failure(
                        db, session.user_id, request_ip(request), purpose
                    )
                else:
                    issued = await _rotate(db, request, session, **flags)
    except SessionGone:
        raise _refuse(401, "not_authenticated") from None  # rolled back: the code is unspent
    if issued is None:
        if mail:
            background.add_task(notify_mfa_failures, session.user_id, session.email)
        return _invalid_code(background)
    # The code is spent and the old session gone: answer, whatever happens to the slots.
    await give_back_after_commit(attempt.succeed())
    set_session_cookie(response, issued)
    return {"ok": True}


@router.post("/mfa/verify", response_model=None)
async def verify(
    body: CodeIn,
    request: Request,
    response: Response,
    background: BackgroundTasks,
    _: Annotated[UserContext, Depends(require_user)],
    info: Info,
) -> dict[str, Any] | JSONResponse:
    """The second step after sign-in: TOTP (or recovery) code. Sets the 12 h admin window and,
    as the same code, the step-up."""
    return await _second_factor_endpoint(
        body, request, response, background, info, "verify", mfa=True, stepup=True
    )


@router.post("/mfa/stepup", response_model=None)
async def stepup(
    body: CodeIn,
    request: Request,
    response: Response,
    background: BackgroundTasks,
    _: Annotated[UserContext, Depends(require_user)],
    info: Info,
) -> dict[str, Any] | JSONResponse:
    """Step-up: a TOTP or recovery code, good for 5 minutes."""
    return await _second_factor_endpoint(
        body, request, response, background, info, "stepup", stepup=True
    )


@router.post("/reauth/totp", response_model=None)
async def reauth_with_totp(
    body: CodeIn,
    request: Request,
    response: Response,
    background: BackgroundTasks,
    _: Annotated[UserContext, Depends(require_user)],
    info: Info,
) -> dict[str, Any] | JSONResponse:
    """Re-authentication by TOTP, for admins only (ADR 0003 section 6). One code sets
    ``reauth_at``, ``mfa_at`` and ``stepup_at``."""
    if _session(info).stored_role != "admin":
        raise _refuse(403, "forbidden")
    return await _second_factor_endpoint(
        body, request, response, background, info, "reauth", reauth=True, mfa=True, stepup=True
    )
