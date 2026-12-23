# shellcheck shell=bash
# A command that fails is a refusal, never an empty answer (#1631). Sourced by test-install-check.sh, which
# gives it the install folder, expect, mksecrets, the probe's stub docker and the good .env.
# A faulty tool runs the real one and then fails, after the right output: only its status tells.
cp "$work/env.good" "$install/.env"; mksecrets
broke="$work/broke"; mkdir "$broke"
for tool in jq grep sed sort cut awk getent docker; do
  real="$(command -v "$tool")"
  [ "$tool" != docker ] || real="$stub/docker"
  cat > "$broke/$tool" <<STUB
#!/usr/bin/env bash
"$real" "\$@"; rc=\$?
[[ "\${BROKE_TOOL-}" == $tool ]] || exit "\$rc"
hit=0
for a in "\$@"; do
  case "\$BROKE_HOW" in
    is) [[ "\$a" != "\$BROKE_ARG" ]] || hit=1 ;;
    has) [[ "\$a" != *"\$BROKE_ARG"* ]] || hit=1 ;;
  esac
done
[[ "\$BROKE_HOW" != line || "\$*" != "\$BROKE_ARG" ]] || hit=1
[[ "\$BROKE_HOW" != c-locale || "\${LC_ALL-}" != C ]] || hit=1
(( hit )) || exit "\$rc"
echo >> "$work/broke-calls"
mapfile -t calls < "$work/broke-calls"
(( \${BROKE_AT:-0} == 0 || \${#calls[@]} == \${BROKE_AT:-0} )) || exit "\$rc"
[[ $tool != getent ]] || exit 1   # getent's 2 is "no such group"
exit 2
STUB
  chmod +x "$broke/$tool"
done
# broken NAME TOOL HOW ARG CALL(0: every one) REFUSAL [check args...]
broken() {
  local name="$1" tool="$2" how="$3" arg="$4" at="$5" pat="$6"
  shift 6
  : > "$work/broke-calls"
  PATH="$broke:$PATH" LC_ALL=POSIX BROKE_TOOL="$tool" BROKE_HOW="$how" BROKE_ARG="$arg" BROKE_AT="$at" \
    expect "status: $name" 1 "$pat" "$@"
}
# The lists of the secret files, and the host's groups and accounts.
listed='the names of the secrets could not be listed'
broken "the secrets of compose.prod.yaml" jq is '.secrets | keys[]' 0 "$listed"
broken "the secrets of the real render" jq is '.secrets // {} | keys[]' 0 "$listed"
broken "sorting the secret names" sort c-locale '' 0 "$listed"
broken "asking for the group" getent is group 0 'could not ask this host for group 10010'
broken "listing the accounts" getent is passwd 0 "could not list this host's accounts"
broken "reading the group's members" cut is -f4 0 'the members of group 10010 could not be read'
broken "searching the accounts" awk has '$4 == g' 0 'the accounts of this host could not be searched'
# --probe: which services mount a secret.
unprobed='could not list the services that mount a secret'
PROBE_OUT=$'app_secret_key OK\n' broken "the probe's services, jq" jq has 'select((.value.secrets // [])' 0 "$unprobed" --probe
PROBE_OUT=$'app_secret_key OK\n' broken "the probe's services, compose" docker line 'compose config --format json' 2 "$unprobed" --probe
# The real render's addresses, and the searches of the env file.
trusted='.services.web.environment.CLASSBEAT_TRUSTED_PROXIES // ""'
broken "the published addresses" jq is '.services.web.ports // [] | .[] | .host_ip // ""' 0 'the published addresses could not be listed'
broken "the address of the PROXY_IP render" jq is "$trusted" 1 'the render with PROXY_IP could not be read'
broken "the trusted proxy of the real render" jq is "$trusted" 2 'the trusted proxy could not be read from the real render'
broken "the trusted proxy before swag's address" jq is "$trusted" 3 'the real render could not be read \(jq failed\)'
broken "whether web publishes a port" jq is '.services.web.ports // [] | length == 0' 0 'the real render could not be read \(jq failed\)'
PROD_CHECK_SWAG_CONTAINER='not a name' expect "status: a swag container name that is none" 1 'PROD_CHECK_SWAG_CONTAINER is not a container name'
misnamed='could not be checked for misnamed CLASSBEAT_ keys'
broken "the compose files' variables" grep is -Eo 0 "$misnamed"
broken "the env file's CLASSBEAT_ keys" sed has '(CLASSBEAT_' 0 "$misnamed"
broken "sorting the keys" sort is -u 1 "$misnamed"
broken "the search for a client secret" grep has 'client_secret[a-z0-9_]*' 0 'could not be searched for a client secret'
broken "the search for PROXY_IP" grep has 'PROXY_IP[[:space:]]*=' 0 'could not be searched for PROXY_IP'
# The rules on the renders and on the files' text.
broken "the trusted proxy of a dummy render" jq is "$trusted | tostring" 0 'the trusted proxy could not be read \(jq failed\)'
unsearched='its text could not be searched'
broken "leaving the comments out" grep is '^[[:space:]]*#' 0 "$unsearched"
broken "the keys in the files' text" grep has '(env_file|label_file' 0 "$unsearched"
broken "client_secret in the files" grep is client_secret 0 "$unsearched"
broken "client_secret's allowed lines" grep has '- oauth_(google' 0 "$unsearched"
broken "a secret's value in a render" grep is -Fc 0 "could not be searched for a client secret's value"
broken "the Turnstile site key" jq is '.services.web.environment.CLASSBEAT_TURNSTILE_SITE_KEY // ""' 0 'the real render could not be read \(Turnstile\)'

# The search and the list that only the checkout run has, on a copy of the checkout without the compose
# self-tests (minutes long, and not what is tested here). Both refuse before anything that needs a daemon.
co="$work/checkout"; mkdir -p "$co/docs"
cp -r "$root/scripts" "$co/scripts"; cp -r "$root/docs/runbooks" "$co/docs/runbooks"
cp "$root"/compose*.yaml "$root/.env.example" "$co/"
for part in compose spotdown yaml; do echo '# left out' > "$co/scripts/check-prod-compose-selftest-$part.bash"; done
repo_broken() {   # repo_broken NAME TOOL HOW ARG CALL SECRETS_DIR REFUSAL
  local out rc=0
  : > "$work/broke-calls"
  out="$(PATH="$broke:$PATH" BROKE_TOOL="$2" BROKE_HOW="$3" BROKE_ARG="$4" BROKE_AT="$5" \
    PROD_CHECK_ENV_FILE="$install/.env" PROD_CHECK_SECRETS_DIR="$6" "$co/scripts/check-prod-compose.sh" 2>&1)" || rc=$?
  if [ "$rc" = 1 ] && grep -q -- "$7" <<<"$out" && ! grep -q -- "$canary" <<<"$out"; then ok "status: $1"
  else bad "status: $1 (rc $rc, want 1 and '$7'): $(tail -3 <<<"$out")"; fi
}
repo_broken "the search for COMPOSE_FILE" grep has 'COMPOSE_FILE=' 0 '' 'could not be searched for COMPOSE_FILE'
repo_broken "the self-test's secret names" jq is '.secrets | keys[]' 2 "$install/secrets" "$listed"

# Dummy renders never read the folder's .env (Compose 2.27.1 does that unless an env file is named).
# These stubs stand in for it: one reads the .env for a render that names none, one fails such a render.
for how in reads fails; do
  mkdir "$work/cwd-$how"
  cat > "$work/cwd-$how/docker" <<STUB
#!/usr/bin/env bash
if [ "\${1-}" = compose ] && [[ " \$* " == *" -f "* && " \$* " != *" --env-file "* && " \$* " != *"/probe.yaml "* ]]; then
  [ $how = reads ] || exit 1
  shift; exec "$real_docker" compose --env-file "\$PWD/.env" "\$@"
fi
exec "$real_docker" "\$@"
STUB
  chmod +x "$work/cwd-$how/docker"
done
for setting in TURNSTILE_ENABLED=false MOWL_QR_ENABLED=false OAUTH_GOOGLE_CLIENT_ID=123-abc.apps.googleusercontent.com; do
  cp "$work/env.good" "$install/.env"; echo "$setting" >> "$install/.env"
  PATH="$work/cwd-reads:$PATH" expect "a .env with $setting is not read by the dummy renders" 0 '^install check'
done
cp "$work/env.good" "$install/.env"
PROXY_IP=172.29.90.10 PATH="$work/cwd-fails:$PATH" expect "every dummy render names its env file" 0 '^install check'
