"""A cascade takes the tables in the order their foreign keys were created, which a restored dump
may change (ADR 0005 section 2). ``created_last`` puts one last, as such a dump may have it."""

from jobcore import JobsEnv


def created_last(env: JobsEnv, table: str, references: str) -> None:
    """Create the foreign key of ``table`` to ``references`` again, so its cascade comes after the
    others'. The module's schema keeps that order; the constraint itself is unchanged."""
    name, definition = env.sql(
        "SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE contype = 'f' "
        "AND conrelid = CAST(:t AS regclass) AND confrelid = CAST(:r AS regclass)",
        t=table,
        r=references,
    ).one()
    env.sql(f'ALTER TABLE {table} DROP CONSTRAINT "{name}"')
    env.sql(f'ALTER TABLE {table} ADD CONSTRAINT "{name}" {definition}')
