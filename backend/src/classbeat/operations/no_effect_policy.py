"""How an attempt fails once its reconciliation proved an uncertain write had no effect. Pure.

The attempt is retried (with backoff) and the next one takes the ``failed`` row over (ADR 0005
section 4's closest retryable category). Except when the provider answered the write with a
used-up quota: a retry would only be refused again, so the job ends with that failure (#1589).
"""

from typing import Final

from classbeat.jobs import JobFailure

NO_EFFECT_CATEGORY: Final = "upstream_unavailable"
QUOTA_CATEGORY: Final = "quota_exhausted"


def no_effect_failure(answered: JobFailure | None) -> JobFailure:
    """The attempt's failure; ``answered`` is how this attempt's own call failed, if it called."""
    if answered is not None and answered.category == QUOTA_CATEGORY:
        return answered
    return JobFailure(NO_EFFECT_CATEGORY)
