"""Small helpers shared by the sign-up, sign-in, reset and email routes (ADR 0003 sections 5, 9)."""

import logging
import re
from collections.abc import Awaitable, Sequence
from typing import Annotated

from fastapi import Request
from pydantic import AfterValidator
from sqlalchemy.exc import DBAPIError
from sqlalchemy.exc import TimeoutError as PoolTimeout
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from classbeat.auth.limit_writes import LimitBusy
from classbeat.auth.ratelimit import Attempt, Bucket, RateLimited, RateLimiter
from classbeat.log import describe_database_error
from classbeat.mail import Mailer

logger = logging.getLogger(__name__)

EMAIL_MAX = 254
_PART = r"[^@\s<>\"',;:()\[\]\\]+"
_EMAIL = re.compile(rf"{_PART}@{_PART}\.{_PART}")


def check_email(value: str) -> str:
    """A plausible single address; anything with whitespace, control characters or a second
    ``@`` is refused (it ends up in a mail header)."""
    value = value.strip()
    if len(value) > EMAIL_MAX or not _EMAIL.fullmatch(value) or not value.isprintable():
        raise ValueError("not a valid email address")
    return value


EmailAddress = Annotated[str, AfterValidator(check_email)]


def factory(request: Request) -> async_sessionmaker[AsyncSession]:
    return request.app.state.session_factory


def mailer(request: Request) -> Mailer:
    return request.app.state.mailer


def limiter(request: Request) -> RateLimiter:
    return request.app.state.limiter


def user_agent(request: Request) -> str | None:
    return request.headers.get("user-agent")


async def reserve(request: Request, buckets: Sequence[Bucket]) -> Attempt:
    """Reserve the slots; raise ``RateLimited`` (429 with Retry-After) above a limit."""
    attempt = await limiter(request).begin(buckets)
    if not attempt.allowed:
        raise RateLimited(attempt.retry_after)
    return attempt


async def give_back_after_commit(release: Awaitable[None]) -> None:
    """Give slots back (``attempt.succeed()``, ``limiter.release(...)``) once the route's change is
    committed: a failure is logged and the request goes on (#1610).

    An exception here would answer 503 for something that happened, and lose what only the answer
    carries (recovery codes, a new session cookie) and every queued mail. A slot not given back
    stays counted until its window ends, so no limit gets weaker. Only the database not doing the
    write is caught: a lock timeout, another database error, no free connection. Before a commit,
    await the release itself: its 503 ``busy`` is then true."""
    try:
        await release
    except LimitBusy:
        logger.warning("rate limit slot not given back: lock timeout")
    except DBAPIError as exc:
        logger.error("rate limit slot not given back: %s", describe_database_error(exc))
    except PoolTimeout:
        logger.error("rate limit slot not given back: no free database connection")
