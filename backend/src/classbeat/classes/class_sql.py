"""SQL shared by the class delete (``removal``), the draft pick (``service``) and the discard of a
failed first creation (``classbeat.jobs.discard``): the class row lock, the open-job check and the
delete; and the class delete's locks on the class's jobs, which come before the class row (the lock
order of ADR 0005 section 2, #1687)."""

from typing import Final

from sqlalchemy import text

OPEN_JOB: Final = "('queued', 'running', 'waiting_for_approval')"

LOCK_CLASS = text(
    "SELECT current_revision_id, approved_swedebeat_match_id FROM classes "
    "WHERE id = :class_id AND owner_id = :owner_id FOR UPDATE"
)
OPEN_JOB_SQL = text(
    "SELECT 1 FROM jobs WHERE owner_id = :owner_id AND class_id = :class_id "  # noqa: S608 - constants only
    f"AND state IN {OPEN_JOB} LIMIT 1"
)
# Every job the class's cascade deletes: its own and its clip renders (``preview_class_id``, which
# ``OPEN_JOB_SQL`` leaves out). Newest first: a discard holds the first design, then its cascade
# takes the older reading.
_JOBS_OF = (
    "SELECT id FROM jobs WHERE owner_id = :owner_id "
    "AND (class_id = :class_id OR preview_class_id = :class_id) "
)
LOCK_JOBS = text(_JOBS_OF + "ORDER BY created_at DESC, id FOR UPDATE")
# A job of the class that ``LOCK_JOBS`` did not lock (it was inserted after).
UNLOCKED_JOB_SQL = text(_JOBS_OF + "AND id <> ALL(CAST(:locked AS uuid[])) LIMIT 1")
DELETE_CLASS = text("DELETE FROM classes WHERE id = :class_id AND owner_id = :owner_id")
