# shellcheck shell=bash
# The rules of the production stack, one list for every render: the dummy ones (check_common, per
# variant) and the owner's real one (check_real).
# Sourced by check-prod-compose.sh, never run on its own; it shares that script's shell, variables and functions.

# The peer whose X-Forwarded-For web believes, whatever file set it; only web may have the variable
# (check_keys).
check_trusted_proxy() {
  local trusted
  trusted="$(jq -r '.services.web.environment.CLASSBEAT_TRUSTED_PROXIES // "" | tostring' <<<"$J")" \
    || fail "the trusted proxy could not be read (jq failed)" || return 1
  proxy_ip_ok "$trusted" \
    || fail "web: CLASSBEAT_TRUSTED_PROXIES must be one private IPv4 address (PROXY_IP in .env, unless a file in COMPOSE_FILE sets the variable)" \
    || return 1
}

# The rules as one jq program, so that a render is judged by one process: the first rule that is broken
# is the answer, and the rules after it are not evaluated. rule: the services that break it, by name.
# holds: a rule of the whole stack. held: exactly the services $want have f. each: f holds for every
# service of $want (a missing one does not hold it). none: no service has f.
# shellcheck disable=SC2016  # jq variables, not shell ones
stack_rules='
  def names(f): [.services | to_entries[] | select(.value | f) | .key];
  def rule($bad; $msg): {bad: $bad, msg: $msg};
  def holds(c; $msg): rule(if c then [] else [""] end; $msg);
  def held($want; f; $msg): rule(names(f) as $h | ($h - $want) + ($want - $h); $msg);
  def each($want; f; $msg): rule(.services as $s | [$want[] | . as $n | select($s[$n] | f | not)]; $msg);
  def none(f; $msg): rule(names(f); $msg);
  def others($keep; f; $msg): rule([.services | to_entries[] | select(.key | IN($keep[]) | not) | select(.value | f) | .key]; $msg);
  def only($one; f; $msg): rule([.services | to_entries[] | select(.key == $one) | select(.value | f) | .key]; $msg);
  def env(k): .environment // {} | has(k);
  def mounts($n): .secrets // [] | any(.source == $n);
  "=" + ([first((
    holds(.services | has("mailpit") | not; "no mailpit in production"),
    holds((.volumes // {} | keys) == ["db-data"]; "the only named volume is db-data"),
    others(["web"]; .ports // [] | length > 0; "only web may publish a port (db must not publish ports)"),
    holds(.networks.backend.internal == true; "the backend network must be internal"),
    each(["db","migrate","db-functions"]; (.networks // {} | keys) == ["backend"];
      "db, migrate and db-functions live on backend only"),
    each(["worker"]; ((.networks // {} | keys) - ["spotdown"]) == ["backend","egress"];
      "worker joins backend and egress only (and the external spotdown network with compose.prod.spotdown.yaml)"),
    each(["web"]; .read_only == true; "web must be read-only"),
    each(["web","worker"]; (.cap_drop // []) == ["ALL"] and ((.security_opt // []) | index("no-new-privileges:true") != null);
      "web and worker drop every capability and set no-new-privileges"),
    each(["web","db"]; .healthcheck.test != null; "web and db need their healthchecks"),
    none(env("CLASSBEAT_ENVIRONMENT") and .environment.CLASSBEAT_ENVIRONMENT != "prod";
      "web, migrate and worker must run as prod"),
    each(["web"]; .environment.CLASSBEAT_ENVIRONMENT == "prod"; "web must run as prod"),
    only("web"; mounts("anthropic_api_key"); "web must not mount a model key"),
    # ADR 0035 section 8: classbeat holds no SwedeBeat key. An old server copy must not mount the
    # retired swedebeat_app secret, nor declare it.
    holds(.secrets // {} | has("swedebeat_app") | not;
      "no secret is named swedebeat_app (the SwedeBeat app key is retired, ADR 0035)"),
    none(mounts("swedebeat_app"); "no service mounts swedebeat_app (the SwedeBeat app key is retired, ADR 0035)"),
    # ADR 0035 section 2: the gateway client key (a file) and its origin are web and worker only.
    held(["web","worker"]; mounts("swedebeat_gateway_key"); "swedebeat_gateway_key belongs to web and worker only"),
    held(["web","worker"]; env("CLASSBEAT_SWEDEBEAT_GATEWAY_URL"); "the SwedeBeat gateway URL belongs to web and worker only"),
    others(["worker"]; env("CLASSBEAT_WORKER_CONCURRENCY"); "CLASSBEAT_WORKER_CONCURRENCY belongs to the worker only"),
    others(["web","worker"]; env("CLASSBEAT_SONG_PICKING") or env("CLASSBEAT_COMPOSER_FLOW")
      or env("CLASSBEAT_MOWL_LISTING_LAG_SECONDS") or env("CLASSBEAT_SPOTIFY_LISTING_LAG_SECONDS");
      "the pre-production switches and lags belong to web and worker only"),
    none(env("CLASSBEAT_TURNSTILE_FAKE"); "CLASSBEAT_TURNSTILE_FAKE is never set in a production file"),
    only("worker"; env("CLASSBEAT_MOWL_QR_ENABLED"); "the MOWL QR sign-in belongs to web only"),
    # ADR 0025 (#724, Amendment 2): the Turnstile secret, switch and site key are web only.
    held(["web"]; mounts("turnstile_secret_key"); "turnstile_secret_key belongs to web only"),
    held(["web"]; .environment // {} | keys | any(startswith("CLASSBEAT_TURNSTILE_")); "the Turnstile settings belong to web only"),
    # ADR 0019 (#790): the passkey settings belong to web only.
    held(["web"]; env("CLASSBEAT_PASSKEYS") or env("CLASSBEAT_WEBAUTHN_RP_ID"); "the passkey settings belong to web only"),
    each(["web"]; .environment.CLASSBEAT_LOCALES | tostring | length > 0; "the offered languages are set on web"),
    only("worker"; env("CLASSBEAT_LOCALES"); "the offered languages belong to web only"),
    only("worker"; mounts("database_maint_password"); "worker must not mount the maint password"),
    held(["db","db-functions"]; mounts("postgres_password"); "postgres_password belongs to db and db-functions only"),
    held(["web"]; env("CLASSBEAT_SMTP_CA_FILE"); "CLASSBEAT_SMTP_CA_FILE belongs to web only (migrate would fail on an unmounted file)"),
    holds(.networks["web-out"].ipam.config == [{"subnet":"172.29.80.0/24","gateway":"172.29.80.1"}] and (.networks["web-out"].external // false | not);
      "web-out keeps its fixed subnet and gateway"),
    held(["web"]; .networks // {} | has("web-out"); "only web joins web-out"),
    none((.logging.options["max-size"] // null) == null; "every service needs log rotation")
  ) | select(.bad | length > 0))]
  | map(if .bad == [""] then .msg else "\(.bad | unique | join(", ")): \(.msg)" end) | join(""))'

# Every render, with check_keys, check_secret_mounts and check_oauth. Nothing here compares with a
# dummy value or with a default the owner may change in .env. 1 with the reason of the first violation.
check_stack() {
  local bad rc=0
  q '.services | has("caddy") | not' || fail "no caddy: swag terminates TLS (#492)" || return 1
  # classbeat never runs spotdown (#1526): refused first, with its own message, before the generic rules.
  check_no_spotdown_hosted || return 1
  bad="$(jq -r "$stack_rules" <<<"$J" 2>/dev/null)" || rc=$?
  (( rc == 0 )) && [[ "$bad" == =* ]] \
    || fail "jq failed (status $rc), so the rules of the stack were not judged (run the check again)" || return 1
  [[ "$bad" == "=" ]] || fail "${bad#=}" || return 1
  check_trusted_proxy || return 1
}

# The dummy renders: every rule above, and those that compare with a dummy value or with a default the
# owner may change in .env (on the real render, check_real_values judges what a file may not set).
check_common() {
  check_stack || return 1
  q '[.services.db, .services["db-functions"] | .image] | all(. == "ghcr.io/pernemark/classbeat-db:0.0.0")' \
    || fail "db and db-functions run the release's classbeat-db image (ADR 0020)" || return 1
  q '[.services.web, .services.worker, .services.migrate | .image] | all(. == "ghcr.io/pernemark/classbeat:0.0.0")' \
    || fail "web, worker and migrate run the release's classbeat image (ADR 0020)" || return 1
  q '[.services.web, .services.worker | .environment.CLASSBEAT_SWEDEBEAT_GATEWAY_URL] | all(. == "")' \
    || fail "the SwedeBeat gateway URL is unset by default (the owner sets SWEDEBEAT_GATEWAY_URL in .env)" || return 1
  q '[.services.web, .services.worker | .environment.CLASSBEAT_SWEDEBEAT_STUDIO] | all(. == "")' \
    || fail "the SwedeBeat studio is off by default on web and worker (ADR 0036; the owner sets SWEDEBEAT_STUDIO in .env)" || return 1
  q '.services.web.environment.CLASSBEAT_SWEDEBEAT_ENABLED == "false"' \
    || fail "Swedebeat must be off by default" || return 1
  q '.services.worker.environment.CLASSBEAT_SWEDEBEAT_ENABLED == "false"' \
    || fail "Swedebeat must be off by default on the worker too" || return 1
  # Pre-production switches (roadmap Amendment 36, ADR 0038 section 2, #1498): the default render is
  # off on web and the worker (the owner turns them on in .env, never the shipped default), the lags
  # are unset and the worker's concurrency is 2.
  q '[.services.web, .services.worker | .environment.CLASSBEAT_SONG_PICKING] | all(. == "false")' \
    || fail "song picking must be off by default on web and worker (the owner sets SONG_PICKING in .env)" || return 1
  q '[.services.web, .services.worker | .environment.CLASSBEAT_COMPOSER_FLOW] | all(. == "false")' \
    || fail "the composer flow must be off by default on web and worker (the owner sets COMPOSER_FLOW in .env)" || return 1
  q '[.services.web, .services.worker | .environment.CLASSBEAT_MOWL_LISTING_LAG_SECONDS, .environment.CLASSBEAT_SPOTIFY_LISTING_LAG_SECONDS] | all(. == "")' \
    || fail "the listing lags are unset by default on web and worker (the owner measures them)" || return 1
  q '.services.worker.environment.CLASSBEAT_WORKER_CONCURRENCY == "2"' \
    || fail "the worker's concurrency is 2 by default" || return 1
  q '.services.web.environment.CLASSBEAT_SKETCH_WITHOUT_MOWL == "invite_only"' \
    || fail "a class before MOWL is for invited users only by default (the owner sets SKETCH_WITHOUT_MOWL in .env)" || return 1
  q '.services.web.environment.CLASSBEAT_MOWL_QR_ENABLED == "true"' \
    || fail "the MOWL QR sign-in must be on by default (ADR 0028)" || return 1
  # On by default (the dummy render sets no TURNSTILE_ENABLED; "false" is the owner's own emergency
  # setting in .env, never the shipped default). Passkeys are off by default (ADR 0019).
  q '.services.web.environment.CLASSBEAT_TURNSTILE_ENABLED == "true"' \
    || fail "Turnstile must be on by default (ADR 0025 Amendment 2)" || return 1
  q '.services.web.environment.CLASSBEAT_PASSKEYS == "false"' \
    || fail "passkeys must be off by default" || return 1
  q '.services.web.environment.CLASSBEAT_SMTP_CA_FILE == "/run/smtp-ca/bridge.pem"' \
    || fail "web must get SMTP_CA_FILE" || return 1
  q '.services.web.environment.CLASSBEAT_PUBLIC_BASE_URL == "https://classbeat.example.test"' \
    || fail "the public origin is https:// plus CLASSBEAT_DOMAIN" || return 1
  check_keys || return 1
  check_oauth || return 1
  check_oauth_values || return 1
  check_secret_mounts || return 1
  check_spotdown_parts || return 1
  check_player_parts || return 1
}
