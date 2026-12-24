# shellcheck shell=bash
# The owner's real PROXY_IP, the swag address and the no-client-secret rule for env files.
# Sourced by check-prod-compose.sh, never run on its own; it shares that script's shell, variables and functions. Part of the check-prod-compose split (#763): no check lives here that is not in the original.
# --- The owner's real PROXY_IP (#495) -------------------------------------------------------------
# Renders compose.prod.yaml with the owner's PROXY_IP: the shell's when set (compose prefers it),
# else the env file's, as Compose reads it. The other variables stay the dummies above. An install needs
# it, so there a render that fails is a refusal; in a checkout the env file need not name it (returns 2).
# This judges PROXY_IP itself, also where an overlay replaces it; what web really trusts is judged in
# the real render (check_real).
check_owner_proxy_ip() {
  local file="$1" shell_set="$2" shell_val="$3" out value named=true
  if [[ -z "$shell_set" && "$mode" != install ]]; then
    [[ -f "$file" ]] || return 2
    named="$(env_vars "$file" | jq 'has("PROXY_IP")')" \
      || fail "$file could not be read for PROXY_IP (docker compose or jq failed)" || return 1
  fi
  if [[ -n "$shell_set" ]]; then
    out="$(PROXY_IP="$shell_val" docker compose --env-file "$no_env" -f "$dir/compose.prod.yaml" config --format json 2>/dev/null)" \
      || fail "compose.prod.yaml does not render with PROXY_IP from the environment" || return 1
  elif [[ "$named" != false ]]; then
    out="$(env -u PROXY_IP docker compose --env-file "$(native_path "$file")" -f "$dir/compose.prod.yaml" \
      config --format json 2>/dev/null)" \
      || fail "compose.prod.yaml does not render with PROXY_IP from $file (unset or empty?)" || return 1
  else
    return 2
  fi
  value="$(jq -r '.services.web.environment.CLASSBEAT_TRUSTED_PROXIES // ""' <<<"$out")" \
    || fail "the render with PROXY_IP could not be read (jq failed)" || return 1
  proxy_ip_ok "$value" || fail "the real PROXY_IP must be one private IPv4 address (swag's), not a range, list or name" \
    || return 1
}
rc=0; check_owner_proxy_ip "$env_file" "$owner_proxy_ip_set" "$owner_proxy_ip" || rc=$?
case "$rc" in
  0) owner_note="the real PROXY_IP is one private address" ;;
  2) owner_note="no real PROXY_IP set here (only dummies checked)" ;;
  *) exit 1 ;;
esac

# The real PROXY_IP against the address swag really has (#500): a typo such as .130 for .10 is inside
# Docker's allocation range, so the form check above passes it while web would trust nobody.
# swag_address_verdict PROXY_IP "ADDRESS..." (swag's addresses on its networks, empty when the
# container is not visible): 0 the address is one of them, 1 it is not, 2 nothing to compare.
swag_address_verdict() {
  local want="$1" have="$2" what="${3:-PROXY_IP is}" advice="${4:-}" a
  [[ -n "${have//[[:space:]]/}" ]] || return 2
  [[ -n "$advice" ]] || advice="set PROXY_IP to swag's address"
  for a in $have; do [[ "$a" == "$want" ]] && return 0; done
  fail "$what $want but the running swag container has ${have% }: $advice (runbook section 6a)" || return 1
}
# The running swag container's addresses (no output when it is not running or Docker cannot be asked).
swag_addresses() {
  local name="${PROD_CHECK_SWAG_CONTAINER:-swag}"
  [[ "$name" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || { fail "PROD_CHECK_SWAG_CONTAINER is not a container name"; return 1; }
  docker inspect --format '{{if .State.Running}}{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}{{end}}' \
    "$name" 2>/dev/null || true
}

# Where the real stack publishes web (install mode): only web publishes a port, and only on loopback
# (the host's own proxy) or on one private LAN address (compose.prod.lan.yaml, swag on another host),
# never on every interface; swag is not this server (#567).
check_real_ports() {   # check_real_ports RENDERED_JSON
  local j="$1" host hosts trusted
  local J="$j"   # q judges $J
  rule '.services | to_entries[] | select(.key != "web") | select(.value.ports // [] | length > 0) | .key' \
    "only web may publish a port" || return 1
  # As tight as the shipped overlays (check_loopback, check_lan): at most one port, tcp, to web's 8000.
  # Both overlays together, or a second port from an overlay of the owner's own, would publish web twice
  # (#470, review of #576). The host port may differ from 8080 (WEB_HOST_PORT).
  q '(.services.web.ports // []) | length <= 1 and all(.target == 8000 and (.protocol // "tcp") == "tcp")' \
    || fail "web publishes at most one port (container port 8000, tcp): use one overlay, not both (runbook section 6 or 6c)" || return 1
  trusted="$(jq -r '.services.web.environment.CLASSBEAT_TRUSTED_PROXIES // ""' <<<"$j")" \
    || fail "the trusted proxy could not be read from the real render (jq failed)" || return 1
  lines_of hosts jq -r '.services.web.ports // [] | .[] | .host_ip // ""' <<<"$j" \
    || fail "the published addresses could not be listed (jq failed): run the check again" || return 1
  for host in "${hosts[@]}"; do
    [[ "$host" == 127.0.0.1 ]] || proxy_ip_ok "$host" \
      || fail "web is published on '${host:-every interface}': only 127.0.0.1 or one private LAN address (WEB_LAN_ADDRESS), never 0.0.0.0, a name or IPv6" \
      || return 1
    [[ "$host" != "$trusted" ]] \
      || fail "PROXY_IP ($trusted) is this server's own published address: it must be swag's address on the other host" || return 1
  done
}
# What web really trusts, against swag: only where web publishes no port (with the loopback overlay it
# trusts the web-out gateway, with the LAN one swag is on another host). Adds to owner_note.
check_real_swag() {   # check_real_swag RENDERED_JSON REFERENCE_JSON
  local trusted given unpublished addresses rc=0 what="PROXY_IP is" who="PROXY_IP" advice=""
  trusted="$(jq -r '.services.web.environment.CLASSBEAT_TRUSTED_PROXIES // ""' <<<"$1")" \
    && unpublished="$(jq '.services.web.ports // [] | length == 0' <<<"$1")" \
    && given="$(jq -r '.services.web.environment | .CLASSBEAT_TRUSTED_PROXIES // ""' <<<"$2")" \
    || fail "the real render could not be read (jq failed)" || return 1
  if [[ "$unpublished" != true ]]; then
    owner_note="$owner_note; swag is not on the shared network of this host: PROXY_IP not compared with its address"
    return 0
  fi
  # compose.prod.yaml alone gives PROXY_IP: any other value comes from another file of COMPOSE_FILE.
  if [[ "$trusted" != "$given" ]]; then
    what="a file in COMPOSE_FILE sets CLASSBEAT_TRUSTED_PROXIES, so web trusts"; who="web's trusted proxy"
    advice="change the line in that file, or remove it so that PROXY_IP applies"
  fi
  addresses="$(swag_addresses)" || return 1
  swag_address_verdict "$trusted" "$addresses" "$what" "$advice" || rc=$?
  case "$rc" in
    0) owner_note="$owner_note; $who is the running swag container's address" ;;
    2) owner_note="$owner_note; the swag container is not visible here: compare $who with \`docker inspect\` by hand (runbook section 9)" ;;
    *) return 1 ;;
  esac
}
# Every real render (render_real): this shell's, and the one without its variables where that differs.
if [[ "$mode" == install ]]; then
  for i in "${!real_jsons[@]}"; do
    other=""
    (( i == 0 )) || other="check-prod-compose: that is the render without ${shell_reads[*]} of your shell, as an \`up\` from another shell takes it"
    where=" (on your real render: .env, your shell or a file in COMPOSE_FILE may set it)"
    ( rule_where="$where"; check_real_ports "${real_jsons[i]}" ) || { [[ -z "$other" ]] || echo "$other" >&2; exit 1; }
    ( rule_where="$where"; real_ref="${real_refs[i]}"; J="${real_alls[i]}"; check_real ) \
      || { echo "check-prod-compose: the real render (your .env, COMPOSE_FILE and every profile) is refused (above)" >&2
           [[ -z "$other" ]] || echo "$other" >&2; exit 1; }
    check_real_swag "${real_jsons[i]}" "${real_refs[i]}" || { [[ -z "$other" ]] || echo "$other" >&2; exit 1; }
  done
  [[ -z "$shell_note" ]] || owner_note="$owner_note; $shell_note"
fi

# --- A CLASSBEAT_ key the compose files never read (#827) -------------------------------------------
# compose.prod.yaml reads PASSKEYS and passes it on as CLASSBEAT_PASSKEYS, so a CLASSBEAT_PASSKEYS line in
# .env is silently ignored. A warning (not a failure: the line is harmless), naming the KEY only: the
# env file is read for its names (env_vars), a value never reaches a message or the output.
# env_misnamed_keys ENV_FILE: prints KEY for each CLASSBEAT_<NAME> key of the file for which a compose
# file of the stack reads ${NAME}; nothing for a file that is absent or has none.
env_misnamed_keys() {
  local file="$1" keys key name vars=" " found f
  [[ -f "$file" ]] || return 0
  for f in "${prod_files[@]}"; do
    [[ -f "$f" ]] || continue
    found="$(matching -Eo '\$\{[A-Z][A-Z0-9_]*' "$f" | sed 's/^\${//' | sort -u | tr '\n' ' ')" || return 1
    vars+="$found"
  done
  keys="$(env_vars "$file" | jq -r 'keys[] | select(test("^CLASSBEAT_[A-Za-z0-9_]+$"))')" || return 1
  while IFS= read -r key; do
    name="${key#CLASSBEAT_}"
    if [[ -n "$key" && "$vars" == *" $name "* ]]; then printf '%s\n' "$key"; fi
  done <<<"$keys"
}
warn_misnamed_env_keys() {   # warn_misnamed_env_keys ENV_FILE
  local keys key
  keys="$(env_misnamed_keys "$1")" \
    || fail "$1 could not be checked for misnamed CLASSBEAT_ keys (docker compose, jq, grep, sed or sort failed)" || return 1
  while IFS= read -r key; do
    [[ -z "$key" ]] \
      || echo "check-prod-compose: warning: $1 sets $key, which compose.prod.yaml ignores: it reads ${key#CLASSBEAT_} (rename the key, runbook section 5)" >&2
  done <<<"$keys"
}
warn_misnamed_env_keys "$env_file" || exit 1
if [[ $mode == repo ]]; then   # the self-tests and the checkout-only checks (ADR 0020)
mk_env="$tmp/misnamed.env"; mk_canary="misnamed-canary-$RANDOM$RANDOM"
printf 'CLASSBEAT_PASSKEYS=%s\n  export CLASSBEAT_WEBAUTHN_RP_ID = %s\nCLASSBEAT_PASSKEYS=again\nPASSKEYS=true\nWEBAUTHN_RP_ID=x\n# CLASSBEAT_SMTP_HOST=c\nCLASSBEAT_NOT_A_COMPOSE_VARIABLE=%s\nSMTP_HOST=h\n' \
  "$mk_canary" "$mk_canary" "$mk_canary" > "$mk_env"
mk_got="$(env_misnamed_keys "$mk_env" | tr '\n' ' ')"
[[ "$mk_got" == "CLASSBEAT_PASSKEYS CLASSBEAT_WEBAUTHN_RP_ID " ]] \
  || { echo "check-prod-compose: self-test: misnamed .env keys: got '$mk_got'" >&2; exit 1; }
mk_out="$(warn_misnamed_env_keys "$mk_env" 2>&1)"
if grep -qF -- "$mk_canary" <<<"$mk_out" || ! grep -q 'CLASSBEAT_PASSKEYS' <<<"$mk_out"; then
  echo "check-prod-compose: self-test: the misnamed-key warning leaks a value or misses the key" >&2; exit 1
fi
printf 'PASSKEYS=true\nWEBAUTHN_RP_ID=x\nCLASSBEAT_VERSION=1.2.3\nCLASSBEAT_DOMAIN=x\n' > "$mk_env"
[[ -z "$(env_misnamed_keys "$mk_env")$(warn_misnamed_env_keys "$mk_env" 2>&1)" ]] \
  || { echo "check-prod-compose: self-test: a correct .env gave a misnamed-key warning" >&2; exit 1; }
fi

# --- No OAuth client secret in an env file (#507) --------------------------------------------------
# A client secret goes in secrets/oauth_<provider>_client_secret, never in .env (compose would not
# pass it on anyway, so no render shows it). The names are the ones Compose reads from the file
# (env_vars); only they are matched, and no value is printed.
check_env_no_client_secret() {
  [[ -f "$1" ]] || return 0
  local n
  n="$(env_vars "$1" | jq '[keys[] | select(test("client_secret"; "i"))] | length')" \
    || fail "$1 could not be read for a client secret (docker compose or jq failed)" || return 1
  [[ "$n" == 0 ]] \
    || fail "$1 holds a *CLIENT_SECRET* variable: put a client secret in secrets/oauth_<provider>_client_secret" \
    || return 1
}
check_env_no_client_secret "$env_file" || exit 1
# The real render and `up` read the folder's .env, whatever PROD_CHECK_ENV_FILE names.
if [[ $mode == install && ! "$env_file" -ef "$root/.env" ]]; then
  check_env_no_client_secret "$root/.env" || exit 1
  warn_misnamed_env_keys "$root/.env" || exit 1
fi
# COMPOSE_ENV_FILES in the shell names the env files Compose reads instead of .env: the same rule.
if [[ $mode == install && -n "${COMPOSE_ENV_FILES-}" ]]; then
  IFS=, read -r -a listed_env <<<"$COMPOSE_ENV_FILES"
  for f in "${listed_env[@]}"; do
    check_env_no_client_secret "$f" || exit 1
    warn_misnamed_env_keys "$f" || exit 1
  done
fi
if [[ $mode == repo ]]; then   # the self-tests and the checkout-only checks (ADR 0020)
check_env_no_client_secret .env.example || exit 1
for line in 'OAUTH_GOOGLE_CLIENT_SECRET=x' 'export OAUTH_GITHUB_CLIENT_SECRET=' '  oauth_microsoft_client_secret = x' \
  'CLASSBEAT_OAUTH_GOOGLE_CLIENT_SECRET=x' 'CLIENT_SECRET=x' 'OAUTH_GOOGLE_CLIENT_SECRET: x' \
  'export OAUTH_GITHUB_CLIENT_SECRET: "x"'; do
  printf 'OAUTH_GOOGLE_CLIENT_ID=check\n%s\n' "$line" > "$tmp/oauth.env"
  if (check_env_no_client_secret "$tmp/oauth.env" 2>/dev/null); then
    echo "check-prod-compose: self-test: accepted an env file with '$line'" >&2; exit 1
  fi
done
printf 'OAUTH_GOOGLE_CLIENT_ID=123-abc.apps.googleusercontent.com\n# the secret is in secrets/oauth_google_client_secret\n' \
  > "$tmp/oauth.env"
check_env_no_client_secret "$tmp/oauth.env" || { echo "check-prod-compose: self-test: refused a good env file" >&2; exit 1; }
# Self-test: the env file's and the shell's value, as compose reads them.
owner_env="$tmp/owner.env"
expect_owner() {
  local want="$1" line="$2" shell_set="${3:-}" shell_val="${4:-}" rc=0
  printf '%s\n' "$line" > "$owner_env"
  (check_owner_proxy_ip "$owner_env" "$shell_set" "$shell_val" 2>/dev/null) || rc=$?
  [ "$rc" = "$want" ] || {
    echo "check-prod-compose: self-test: real PROXY_IP '$line' (shell '${shell_set:+$shell_val}'): got $rc, want $want" >&2
    exit 1
  }
}
for line in 'PROXY_IP=172.29.90.0/24   # the whole network' 'PROXY_IP=172.16.0.0/12' 'PROXY_IP=0.0.0.0/0' \
  'PROXY_IP=172.29.90.10,172.29.90.130' 'PROXY_IP=8.8.8.8' 'PROXY_IP=swag' 'PROXY_IP=fd00::1' 'PROXY_IP=' \
  'export PROXY_IP=172.29.90.10/32' 'PROXY_IP: 0.0.0.0/0' 'export PROXY_IP : "8.8.8.8"'; do
  expect_owner 1 "$line"
done
expect_owner 0 'PROXY_IP=172.29.90.10                            # swag (section 6)'
expect_owner 0 'PROXY_IP=" 172.29.90.10 "'
expect_owner 0 'PROXY_IP=172.29.80.1'
expect_owner 0 'PROXY_IP: 172.29.90.10'
expect_owner 2 'CLASSBEAT_DOMAIN=classbeat.example.test'
expect_owner 1 'PROXY_IP=172.29.90.10' set 172.29.90.0/24   # the shell's value wins, as in compose
expect_owner 0 'PROXY_IP=172.29.90.0/24' set 172.29.90.10

fi
