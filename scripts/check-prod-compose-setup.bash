# shellcheck shell=bash
# Setup: the temp folder, the dummy values, the real .env render in install mode, and the dummy renders.
# Sourced by check-prod-compose.sh, never run on its own; it shares that script's shell, variables and functions. Part of the check-prod-compose split (#763): no check lives here that is not in the original.
# Git Bash on Windows: the native docker needs a Windows path (pwd -W); elsewhere it is plain pwd.
native="$(pwd -W 2>/dev/null || pwd)"
tmp="$(mktemp -d "$root/.prod-check.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
nginx_image="${PROD_CHECK_NGINX_IMAGE:-nginx:1.28.0}"
site=docs/runbooks/swag-classbeat.subdomain.conf
runbook=docs/runbooks/vps-deploy.md
# The owner's PROXY_IP, captured before the dummies below replace it (compose prefers the shell's).
owner_proxy_ip_set="${PROXY_IP+set}"
owner_proxy_ip="${PROXY_IP-}"
env_file="${PROD_CHECK_ENV_FILE:-$root/.env}"
# `docker compose ... --profile '*' config` as JSON, plus `x-env-files`: where an env_file is (#1611).
# The plain render drops the key, so an env_file that adds no variable (in Compose v5.8.0 and later, a
# file whose line has no `=`) shows nowhere in it. `config --no-interpolate` keeps the key, but not on
# every old Compose: a file of this script's own shows whether this one does. This render is the only
# method, and every step of it must succeed: a failure is a refusal, never "no env_file".
# compose_min is the oldest Compose on which that and the ordinary installs pass (test-install-check.sh).
compose_min=2.26.0
# An empty env file for every render of this script's own: Compose 2.27.1 otherwise also reads the .env
# of the folder the script runs in, so the owner's settings would decide what "the default" is (#1631),
# and a .env that does not parse would fail the probe below with advice to update Compose (#1636).
: > "$tmp/no.env"
no_env="$native/${tmp##*/}/no.env"
unchecked() { echo "check-prod-compose: the compose files could not be checked for env_file: $*" >&2; }
raw_render() {   # raw_render [-f FILE...]
  docker compose "$@" --profile '*' config --no-interpolate --format json 2>/dev/null
}
# jq over one whole JSON document with services; jq's own message is never printed (it can quote a value).
one_render() { jq -cs "if length == 1 and (.[0].services | type) == \"object\" then .[0].services | $1 else error(\"\") end" 2>/dev/null; }
env_files_in='[to_entries[] | select(.value.env_file) | "services.\(.key).env_file"]'
check_key_shown() {
  local raw shown
  printf 'services:\n  p:\n    image: busybox\n    env_file: ./probe.env\n' > "$tmp/probe.yaml"
  : > "$tmp/probe.env"
  raw="$(raw_render --env-file "$no_env" -f "$native/${tmp##*/}/probe.yaml")" \
    || { unchecked "\`docker compose config --no-interpolate\` fails on a file of this script's own. Update Docker Compose to $compose_min or later (\`docker compose version\` shows yours); if it is, run \`docker compose config -q\` yourself to read its message"; return 1; }
  shown="$(one_render "$env_files_in" <<<"$raw")" \
    || { unchecked "jq failed on the render of a file of this script's own, or that render is not whole (is jq installed?)"; return 1; }
  [[ "$shown" == '["services.p.env_file"]' ]] \
    || { unchecked "this Docker Compose is too old to show the key. Update it to $compose_min or later (\`docker compose version\` shows yours)"; return 1; }
}
check_key_shown || exit 1
# Native path for docker on Git Bash (pwd -W): the file is under the checkout or $tmp.
native_path() { local p="$1"; [[ "$p" == "$root"/* ]] && p="$native/${p#"$root"/}"; printf '%s' "$p"; }
# env_vars FILE: what Compose itself reads from an env file, as one JSON object (name: value). Never a
# search of the text: Compose takes more ways to write a variable than a pattern names (`=` or `:`,
# export, spaces, quotes, comments, a value over several lines). A service of this script's own takes the
# file as its env_file, which the same parser reads. 1 when Compose cannot read it or jq fails; Compose's
# message is never printed, and a caller prints no value.
env_vars() {
  local file="$1" path raw q="'" d='$'
  [[ "$file" == /* || "$file" =~ ^[A-Za-z]:[/\\] ]] || file="$root/$file"
  path="$(native_path "$file")"
  path="${path//"$d"/$d$d}"; path="${path//$q/$q$q}"   # literal in the YAML below
  printf "services:\n  p:\n    image: busybox\n    environment: {CHECK_ENV_READ: '1'}\n    env_file: '%s'\n" \
    "$path" > "$tmp/env-read.yaml" || return 1
  raw="$(docker compose --env-file "$no_env" -f "$native/${tmp##*/}/env-read.yaml" config --format json 2>/dev/null)" \
    || return 1
  one_render 'if .p.environment.CHECK_ENV_READ == "1" then .p.environment | del(.CHECK_ENV_READ) else error("") end' <<<"$raw"
}
# compose_json [-f FILE...]: status 1 when the plain render fails (the caller says so), 2 when the files
# could not be checked for env_file (said here).
compose_json() {
  local plain raw want have kept out cmd="\`docker compose --profile '*' config --no-interpolate\`"
  plain="$(docker compose "$@" --profile '*' config --format json 2>/dev/null)" || return 1
  raw="$(raw_render "$@")" \
    || { unchecked "$cmd fails on them although the plain render passes. A variable in an include or extends path does that: write the path out. Else run it yourself with -q to read Compose's message (not printed here)"; return 2; }
  [[ -n "${raw//[[:space:]]/}" ]] || { unchecked "$cmd printed nothing. Run it yourself to see why"; return 2; }
  want="$(one_render keys <<<"$plain")" \
    || { unchecked "the plain render is not one whole JSON document with services, or jq failed. Run the check again; if it stays, update Docker Compose to $compose_min or later, and jq"; return 2; }
  have="$(one_render keys <<<"$raw")" \
    || { unchecked "what $cmd printed is not one whole JSON document with services, or jq failed. Run the check again; if it stays, update Docker Compose to $compose_min or later, and jq"; return 2; }
  [[ -n "$want" && "$want" == "$have" ]] \
    || { unchecked "$cmd shows other services than the plain render. Write every include and extends path out, without a variable"; return 2; }
  kept="$(one_render "$env_files_in" <<<"$raw")" && [[ "$kept" == \[*\] ]] \
    && out="$(jq --argjson kept "$kept" '."x-env-files" = $kept' <<<"$plain" 2>/dev/null)" && [[ -n "$out" ]] \
    || { unchecked "jq failed on the renders. Run the check again; if it stays, update jq"; return 2; }
  printf '%s\n' "$out"
}
# Every variable the dummies below replace, as the owner had it: --probe runs compose with these.
dummy_names=(CLASSBEAT_VERSION CLASSBEAT_DOMAIN PROXY_IP SMTP_HOST SMTP_SENDER SMTP_CA_FILE COMPOSE_PROJECT_NAME
  COMPOSE_FILE PROXY_NETWORK WEB_HOST_PORT WEB_LAN_ADDRESS OAUTH_GOOGLE_CLIENT_ID OAUTH_GITHUB_CLIENT_ID OAUTH_MICROSOFT_CLIENT_ID
  OAUTH_VISIBLE_PROVIDERS SPOTDOWN_URL)
declare -A real_set=() real_val=()
for n in "${dummy_names[@]}"; do
  if [[ -v "$n" ]]; then real_set[$n]=1; real_val[$n]="${!n}"; fi
done
restore_real_env() {
  local n
  for n in "${dummy_names[@]}"; do
    if [[ -n "${real_set[$n]:-}" ]]; then export "$n=${real_val[$n]}"; else unset "$n"; fi
  done
}
if [[ "$mode" == install ]]; then
  # The real settings render with the real .env before the dummies below replace anything.
  [[ -f "$env_file" ]] || { echo "check-prod-compose: no $env_file: cp prod.env.example .env and fill it in (runbook section 5)" >&2; exit 1; }
  # Compose's own error output is never printed, on this or any render (#616 review): it quotes the
  # offending line of an env_file, so a secret file that does not parse as one (a `~` in a client
  # secret, a JSON key, base64) would be printed. A fixed sentence instead; the owner can run
  # `docker compose config -q` by hand to see Compose's message on their own terminal.
  real_json="$(docker compose config --format json 2>/dev/null)" \
    || { echo "check-prod-compose: docker compose config fails with your .env: a required variable is unset (CLASSBEAT_VERSION, CLASSBEAT_DOMAIN, PROXY_IP, SMTP_HOST, SMTP_SENDER) or a file in COMPOSE_FILE, or an env_file it names, does not parse (no env_file is allowed: remove it). Compose's message is not printed (it can quote a line of a secret file): run \`docker compose config -q\` yourself to read it" >&2; exit 1; }
  # The same with every profile, for the allow-list (check_real, #610).
  real_all_json="$(compose_json)" \
    || { [[ $? == 2 ]] || echo "check-prod-compose: docker compose --profile '*' config fails with your .env although the plain render passes: a service behind a profile needs a variable or file the others do not (run \`docker compose --profile '*' config -q\` yourself to read Compose's message; it is not printed here)" >&2; exit 1; }
fi

# Copies next to dummy secret files, so the checkout's own secrets/ is never read.
cp "${prod_files[@]}" "$tmp/"
mkdir "$tmp/secrets"
oauth_providers=(google github microsoft)
for n in postgres_password database_owner_password database_password database_maint_password \
  app_secret_key connection_kek smtp_password anthropic_api_key openai_api_key deepseek_api_key \
  swedebeat_gateway_key turnstile_secret_key spotdown_service_key; do
  # One `NAME=value` line (a dummy, never a real secret): an env_file of it, however spelled, gives
  # the variable DUMMY_SECRET in the render, which check_keys refuses (#610). Not a bare line without
  # `=`: Compose versions differ on it. Up to v5.7.0 it becomes the variable "" with the line as its
  # value; v5.8.0 and later read it as "take this name from the shell" and drop it when unset, so the
  # plain render shows nothing (#1594). The self-test has a bare-line file for the env_file key itself
  # (compose_json above). An empty file would add nothing.
  printf 'DUMMY_SECRET=dummy-secret-%s' "$n" > "$tmp/secrets/$n"
done
# The OAuth client secret files hold a canary (a dummy, never a real secret): it must not appear in
# any rendered file, so compose never inlines a client secret (#507).
oauth_canary="oauth-canary-$RANDOM$RANDOM$RANDOM"
for p in "${oauth_providers[@]}"; do
  printf 'DUMMY_SECRET=%s' "$oauth_canary-$p" > "$tmp/secrets/oauth_${p}_client_secret"
done

swag_ip=172.29.90.10
export CLASSBEAT_VERSION=0.0.0 CLASSBEAT_DOMAIN=classbeat.example.test PROXY_IP="$swag_ip"
export SMTP_HOST=smtp.example.test SMTP_SENDER=noreply@example.test
export SMTP_CA_FILE=/run/smtp-ca/bridge.pem
export COMPOSE_PROJECT_NAME=classbeat-prod-check
unset COMPOSE_FILE PROXY_NETWORK WEB_HOST_PORT
# spotdown's link (#1526): the URL is the overlay's default, whatever the shell exports.
unset SPOTDOWN_URL
lan_ip=192.168.1.20   # the dummy WEB_LAN_ADDRESS (a private address, not swag's)
export WEB_LAN_ADDRESS="$lan_ip"
dir="$native/${tmp##*/}"
# Every render enables all profiles: a service behind `profiles:` would otherwise be left out of the
# rendered file and so of every check below (#512 review B5).
# Compose's error output is never printed (#616 review: it can quote a line of a secret file).
render() {
  compose_json --env-file "$no_env" "$@" \
    || { [[ $? == 2 ]] || echo "check-prod-compose: docker compose config fails on the compose files with dummy values (Compose's message is not printed: run \`docker compose config -q\` yourself)" >&2; return 1; }
}
# compose.prod.yaml's defaults: no OAuth variable set, so every provider is off.
unset OAUTH_GOOGLE_CLIENT_ID OAUTH_GITHUB_CLIENT_ID OAUTH_MICROSOFT_CLIENT_ID OAUTH_VISIBLE_PROVIDERS
# Likewise Turnstile (ADR 0025 Amendment 2): a stray TURNSTILE_ENABLED in the shell must not change the default the rules pin to "true".
unset TURNSTILE_ENABLED TURNSTILE_SITE_KEY
# And the MOWL QR switch (ADR 0028): the default the rules pin is "true", whatever the shell exports.
unset MOWL_QR_ENABLED
defaults="$(render -f "$dir/compose.prod.yaml")"
# Dummy client ids (public values, not secret): web's settings must equal them, so they come from
# the variables and from nothing written into the compose files.
export OAUTH_GOOGLE_CLIENT_ID=check-google-client-id OAUTH_GITHUB_CLIENT_ID=check-github-client-id
export OAUTH_MICROSOFT_CLIENT_ID=check-microsoft-client-id OAUTH_VISIBLE_PROVIDERS=google,github
shared="$(render -f "$dir/compose.prod.yaml")"
loopback="$(render -f "$dir/compose.prod.yaml" -f "$dir/compose.prod.loopback.yaml")"
lan="$(render -f "$dir/compose.prod.yaml" -f "$dir/compose.prod.lan.yaml")"
# compose.prod.yaml with the link to spotdown (#1526; ADR 0040 section 10), checked like the shared variant
# plus the link's own rules (check_spotdown in check-prod-compose-spotdown.bash). Compose does not need the
# external network to exist to render it.
spotdown="$(render -f "$dir/compose.prod.yaml" -f "$dir/compose.prod.spotdown.yaml")"

