"""What a log call of ours may be given (#1672), by name; ``log_scan`` reads the calls by it. Every
entry is one that a log call of today needs. In every class its object can be, it holds a kind, a
state of ours, an id or a number: never a person's or a model's words, a code or token, an address
or an error's text."""

LOG_CALLS = {
    "debug",
    "info",
    "warning",
    "warn",
    "error",
    "exception",
    "critical",
    "fatal",
    "log",
}
# What a value may be worked out with: counts and times, the rules' own functions, and wording
# that a pure module of ours makes from fixed words.
CALLS = {
    "_load_average",
    "_printable",
    "clock",
    "counts",
    "dict",
    "log.extra",
    "matched.counts",
    "printable",
    "round",
    "short_path",
    "sorted",
    "time.perf_counter",
}
# Say nothing of what they are given but a number or fixed words, so they may be given anything.
OF_ANYTHING = {
    "analysis_times.to_ms",
    "describe_database_error",
    "len",
    "outage_policy.log_message",
    "request_fields",
}
# What may be read of a value, or of an error at hand: the object as the code writes it and the name
# that is read of it, never that name alone.
PAIRS = {
    "built.content.omitted_no_bpm",
    "case.name",
    "category.__name__",
    "error.category",
    "error.http_status",
    "error.retry_after",
    "event.kind",
    "exc.request_id",
    "exc.status_code",
    "execution.claimed.job_id",
    "failure.category",
    "flow.purpose",
    "found.missing",
    "found.missing_first",
    "found.sent",
    "found.state",
    "kind.name",
    "lease.attempt",
    "lease.id",
    "lease.kind",
    "logging.ERROR",
    "logging.WARNING",
    "matched.missing",
    "matched.rounds",
    "model.agent.route_key",
    "notice.kind_id",
    "okey.step",
    "outage_policy.FAILED",
    "outage_policy.UNAVAILABLE",
    "outcome.category",
    "outcome.code",
    "outcome.error_class",
    "outcome.http_status",
    "outcome.why",
    "p.run.lease.job_id",
    "record['spotdown_analysis']['rounds']",
    "refused.category",
    "refused.retry_after",
    "refused.why",
    "request.kind",
    "response.status_code",
    "row.id",
    "run.lease.job_id",
    "self._dropped",
    "self.lease.job_id",
    "self.run.lease.job_id",
    "step.accept_with_warning",
    "step.replace",
    "verdict.verdict",
    "w.position",
}
# An error inside an error is an error too; what else is read of one is its text.
ERROR_OF_AN_ERROR = {"__cause__", "__context__", "exceptions", "orig"}
# A request's address, its headers: refused anywhere in a log call.
OF_A_REQUEST = {"url", "raw_path", "query_string", "query_params", "headers", "cookies"}
REQUEST_WORDS = OF_A_REQUEST | {"path", "query"}
ERROR_TEXTS = {
    "TracebackException",
    "format_exc",
    "format_exception",
    "format_exception_only",
    "print_exc",
    "print_exception",
}
ADDS = {"add", "append", "extend", "insert", "update", "write"}
COLLECTS = {"dict", "enumerate", "filter", "iter", "list", "map", "next", "set", "sorted", "tuple"}
MAKES_TEXT = {"ascii", "dumps", "format", "format_map", "join", "pformat", "repr", "str", "vars"}
