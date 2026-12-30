"""Whether this user may read, sketch and change a sketch with no MOWL connection (ADR 0043 section
6, #1664). Decided on the server at every admission of such a job, and read by ``GET
/api/connections`` so the start page knows.

Yes only when both hold: ``CLASSBEAT_SKETCH_WITHOUT_MOWL`` allows it with the effective sign-up
mode (``jobs.without_mowl_policy.allowed``: the environment's and the stored one, read on every
request) and the composer is available to the user (``composer.composer_available``: without it
there is no sketch). Otherwise a job that names no connection is refused ``not_connected``.

It changes no other control: the plan's gates, the cost cap, the credit, the job, revise and chat
limits are checked by the same code for everyone. Without a configured gate the answer is no.

It only reads. In ``user.create`` that is under the owner's lock (ADR 0005 section 2), so it takes
no lock of its own that the end of a connection or a class delete could wait for.
"""

from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from classbeat.config import Settings
from classbeat.context import UserContext
from classbeat.design import composer
from classbeat.flags import effective
from classbeat.flags.core import SignupMode
from classbeat.jobs import without_mowl_policy as policy
from classbeat.jobs.kinds import Refused


@dataclass(frozen=True, slots=True)
class WithoutMowlGate:
    setting: policy.Setting = "never"
    signup: SignupMode = "open"  # the environment's sign-up mode; the stored one may tighten it

    @classmethod
    def from_settings(cls, settings: Settings) -> "WithoutMowlGate":
        return cls(settings.sketch_without_mowl, effective.environment_signup_mode(settings))


_gate = WithoutMowlGate()


def configure(gate: WithoutMowlGate | None) -> None:
    """Set the process's gate (None: a MOWL connection is always needed)."""
    global _gate
    _gate = gate or WithoutMowlGate()


async def available(db: AsyncSession, ctx: UserContext) -> bool:
    """Whether the user may start without a MOWL connection now."""
    if _gate.setting == "never":  # the kill switch: no read needed
        return False
    if not policy.allowed(_gate.setting, await effective.stricter_signup_mode(db, _gate.signup)):
        return False
    return await composer.composer_available(db, ctx)


async def refusal(db: AsyncSession, ctx: UserContext) -> Refused | None:
    """For ``admit`` of a job that names no connection: ``not_connected`` unless ``available``."""
    return None if await available(db, ctx) else Refused(policy.NOT_CONNECTED)
