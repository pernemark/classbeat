"""What a log call of ours may be given (#1672), by name; ``log_scan`` reads the calls by it. A name
is added here when what it holds is a kind, a state, an id or a number in every class
that has it."""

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
# What may be read of a value: kinds, states, ids and numbers, by the name our classes give them.
ATTRIBUTES = {
    "_dropped",
    "accept_with_warning",
    "attempt",
    "category",
    "code",
    "error_class",
    "exc_value",
    "http_status",
    "id",
    "job_id",
    "kind",
    "kind_id",
    "missing",
    "missing_first",
    "name",
    "omitted_no_bpm",
    "position",
    "purpose",
    "replace",
    "rounds",
    "route_key",
    "sent",
    "state",
    "status_code",
    "step",
    "verdict",
    "why",
}
KEYS = {"rounds"}
# What may be read of an error at hand: fixed words that its class was made with, numbers, the id a
# provider gave the request. An error inside it is an error; everything else is its text.
OF_AN_ERROR = {"category", "errno", "http_status", "request_id", "retry_after"}
OF_AN_ERROR |= {"sqlstate", "status_code", "why"}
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
