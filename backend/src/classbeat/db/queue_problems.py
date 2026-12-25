"""What ``QUEUE_QUERY`` found wrong with the job queue, in words (ADR 0005 section 3; moved out of
``queue_check``, #1672). Pure: no I/O."""

from collections.abc import Sequence
from typing import Any, LiteralString

from classbeat.db.queue_check import (
    COLUMN_COUNT,
    EXPECTED_ACL,
    EXPECTED_ATTRIBUTES,
    EXPECTED_DEPENDENCIES,
    EXPECTED_PRIVILEGES,
    QUEUE_FUNCTIONS,
    QUEUE_ROLE,
    QUEUE_VERSION,
    SEARCH_PATH,
    guard_function_signatures,
    guard_trigger_signatures,
)
from classbeat.db.queue_digests import QUEUE_DIGESTS
from classbeat.operator_words import database_object, number


def queue_problems(row: Sequence[Any] | None) -> list[LiteralString]:
    """Problems for one ``QUEUE_QUERY`` row; empty when the queue matches ADR 0005 section 3."""
    if row is None or len(row) != COLUMN_COUNT:
        raise ValueError("the queue query must return eight columns")
    attributes, memberships, settings, dependencies, privileges, functions, foreign, guards = row
    if attributes is None:
        return [f"the role {QUEUE_ROLE} does not exist (run docker/postgres/queue/20-queue.sql)"]
    found: list[LiteralString] = []
    if list(attributes) != EXPECTED_ATTRIBUTES:
        found.append(
            f"{QUEUE_ROLE} must be NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION "
            "BYPASSRLS NOINHERIT"
        )
    if memberships:
        found.append(f"{QUEUE_ROLE} must be a member of no role and have no members")
    if settings:
        found.append(f"{QUEUE_ROLE} must have no role settings and no default privileges")
    if set(dependencies) != EXPECTED_DEPENDENCIES or len(dependencies) != len(set(dependencies)):
        found.append(f"{QUEUE_ROLE} owns or holds privileges other than the expected ones")
    if set(privileges) != EXPECTED_PRIVILEGES or len(privileges) != len(set(privileges)):
        found.append(f"{QUEUE_ROLE} must have exactly its table privileges and USAGE on public")
    if foreign:
        found.append(
            "user-defined functions, operators, triggers or rules, or expressions calling a "
            "built-in that runs SQL text, exist besides the queue functions (ADR 0005 section 3): "
            + ", ".join(database_object(name) for name in foreign)
        )
    # The M5 guard triggers must be there too, not only allowed (review of #233): a dropped or
    # disabled ledger trigger would let maint release a reservation.
    expected_guards = sorted([*guard_function_signatures(), *guard_trigger_signatures()])
    if sorted(guards) != expected_guards:
        found.append(
            "the M5 guard triggers (credit_ledger_guard, admin_audit_guard, redeem_codes_guard) "
            "are missing or differ from their pinned definition (ADR 0005 section 3, amendments of "
            "2026-10-30 and 2026-10-31)"
        )
    by_name: dict[str, list[list[str]]] = {}
    for item in functions:
        parts = item.split("|")
        by_name.setdefault(parts[0], []).append(parts)
    for name, args in QUEUE_FUNCTIONS.items():
        rows = by_name.get(name, [])
        if len(rows) != 1:
            found.append(f"public.{name} must exist exactly once, found {number(len(rows))}")
            continue
        expected = [
            name,
            args,
            "true",
            QUEUE_ROLE,
            SEARCH_PATH,
            QUEUE_VERSION,
            QUEUE_DIGESTS.get(name, ""),
            EXPECTED_ACL,
        ]
        if rows[0] != expected:
            found.append(
                f"public.{name} differs from the shipped definition (owner, SECURITY DEFINER, "
                "search_path, version, md5 or ACL)"
            )
    return found
