# shellcheck shell=bash
# The values the check judges are the ones Compose uses (#1636): the real render, whatever file set
# them, and an env file as Compose reads it. Sourced by test-install-check.sh after
# test-install-check-status.bash, whose `broken` and `repo_broken` it uses.
cp "$work/env.good" "$install/.env"; mksecrets
# The good .env with a line in place of its PROXY_IP.
with_proxy_ip() { cp "$work/env.good" "$install/.env"; sed -i '/^PROXY_IP=/d' "$install/.env"; echo "$1" >> "$install/.env"; }
with_line() { cp "$work/env.good" "$install/.env"; printf '%s\n' "$@" >> "$install/.env"; }

# The trusted proxy, in each way Compose lets .env write it.
for line in 'PROXY_IP: 0.0.0.0/0' 'PROXY_IP : "8.8.8.8"' "export PROXY_IP: '172.29.90.10,172.29.90.11'"; do
  with_proxy_ip "$line"
  expect "refused: $line" 1 'PROXY_IP must be one private'
done
with_proxy_ip 'export PROXY_IP: "172.29.90.10"   # swag'
expect "good: PROXY_IP with a colon, export and quotes" 0 'the real PROXY_IP is one private address'
# An install needs it: a file without it is a refusal, not a note.
grep -v '^PROXY_IP=' "$work/env.good" > "$work/env.no-proxy"
cp "$work/env.good" "$install/.env"
PROD_CHECK_ENV_FILE="$work/env.no-proxy" expect "an env file without PROXY_IP" 1 'does not render with PROXY_IP'

# The trusted proxy as a file of the owner's own sets it: judged in the real render.
own_overlay() {   # own_overlay YAML: compose.extra.yaml, after compose.prod.yaml
  cp "$work/env.good" "$install/.env"
  sed -i 's/^COMPOSE_FILE=.*/COMPOSE_FILE=compose.prod.yaml:compose.extra.yaml/' "$install/.env"
  printf '%b' "$1" > "$install/compose.extra.yaml"
}
trusts() { own_overlay "services:\n  web:\n    environment:\n      CLASSBEAT_TRUSTED_PROXIES: '$1'\n"; }
for value in 0.0.0.0/0 172.29.90.0/24 8.8.8.8 '172.29.90.10,172.29.90.11' swag ''; do
  trusts "$value"
  expect "a file of the owner's sets the trusted proxy to '$value'" 1 'CLASSBEAT_TRUSTED_PROXIES must be one private IPv4 address'
done
trusts 172.29.90.20
expect "a file of the owner's sets a private trusted proxy" 0 '^install check'
PATH="$stub:$PATH" SWAG_OUT='172.29.90.10 ' expect "and it is compared with swag's address" 1 \
  'a file in COMPOSE_FILE sets CLASSBEAT_TRUSTED_PROXIES, so web trusts 172\.29\.90\.20 but the running swag container has 172\.29\.90\.10'
PATH="$stub:$PATH" SWAG_OUT='172.29.90.20 ' expect "and it may be swag's address" 0 "web's trusted proxy is the running swag container's address"

# The client secrets' mounts, as a file of the owner's own sets them.
own_overlay 'services:\n  worker:\n    secrets:\n      - oauth_google_client_secret\n'
expect "a file of the owner's mounts a client secret on the worker" 1 'oauth_google_client_secret is mounted on web only'
own_overlay 'services:\n  web:\n    secrets:\n      - source: oauth_github_client_secret\n        target: /tmp/x\n'
expect "a file of the owner's mounts a client secret elsewhere" 1 'each secret is mounted at its own name'
rm -f "$install/compose.extra.yaml"

# A client secret in .env, in each way Compose lets it be written; the value is a canary.
for line in "OAUTH_GOOGLE_CLIENT_SECRET: $canary" "export OAUTH_GITHUB_CLIENT_SECRET : '$canary'" \
  "  oauth_microsoft_client_secret=\"$canary\"  # c"; do
  with_line "$line"
  expect "a client secret in .env: ${line%%[=:]*}" 1 'holds a \*CLIENT_SECRET\* variable'
done
with_line "# OAUTH_GOOGLE_CLIENT_SECRET: x" 'ADMIN_EMAILS="' 'OAUTH_GOOGLE_CLIENT_SECRET=x' '"'
expect "a comment and a line inside a quoted value name no variable" 0 '^install check'
with_line "CLASSBEAT_PASSKEYS: $canary" "export CLASSBEAT_WEBAUTHN_RP_ID: '$canary'"
expect "a misnamed key written with a colon warns" 0 'warning: .*sets CLASSBEAT_PASSKEYS,'
expect "a misnamed key written with export and a colon warns" 0 'warning: .*sets CLASSBEAT_WEBAUTHN_RP_ID,'
# The folder's .env is what `up` reads, whatever PROD_CHECK_ENV_FILE names.
with_line "OAUTH_GOOGLE_CLIENT_SECRET: $canary"
PROD_CHECK_ENV_FILE="$work/env.good" expect "a client secret in .env beside another env file" 1 '/\.env holds a \*CLIENT_SECRET\* variable'
# A .env Compose cannot parse gets the real render's message, not advice about the Compose version.
with_line "a b $canary"
expect "a .env that does not parse" 1 'docker compose config fails with your \.env'

# Reading the env file: each fault is a refusal.
cp "$work/env.good" "$install/.env"
broken "Compose reading the env file" docker has env-read.yaml 0 'could not be checked for misnamed CLASSBEAT_ keys'
broken "jq on what Compose read" jq has CHECK_ENV_READ 0 'could not be checked for misnamed CLASSBEAT_ keys'
broken "Compose reading it for the client secrets" docker has env-read.yaml 2 'could not be read for a client secret'
mkdir "$work/no-env"
cat > "$work/no-env/docker" <<STUB
#!/usr/bin/env bash
[[ "\$*" != *env-read.yaml* ]] || { echo '{"services":{"p":{}}}'; exit 0; }
exec "$real_docker" "\$@"
STUB
chmod +x "$work/no-env/docker"
PATH="$work/no-env:$PATH" expect "a render without the env file's variables" 1 'could not be checked for misnamed CLASSBEAT_ keys'

# COMPOSE_FILE in a checkout's env file: it says the secret files are on this machine.
printf 'export COMPOSE_FILE: "compose.prod.yaml"\n' > "$work/env.compose-file"
out="$(PROD_CHECK_ENV_FILE="$work/env.compose-file" "$co/scripts/check-prod-compose.sh" 2>&1)" && rc=0 || rc=$?
if [ "$rc" = 1 ] && grep -q '/secrets is not a folder' <<<"$out"; then ok "COMPOSE_FILE with a colon: secrets/ is checked"
else bad "COMPOSE_FILE with a colon (rc $rc): $(tail -2 <<<"$out")"; fi

# A check that needs a tool that is not here says so: every command of PATH but getent.
farm="$work/no-getent"; mkdir "$farm"
ln -s "$real_docker" "$farm/docker"
IFS=: read -r -a path_dirs <<<"$PATH"
# The system's folders first: a wrapper of the same name earlier in PATH may not work from another folder.
for d in /usr/bin /bin "${path_dirs[@]}"; do
  for f in "$d"/*; do
    [[ ! -x "$f" || "${f##*/}" == getent || -e "$farm/${f##*/}" ]] || ln -s "$f" "$farm/${f##*/}"
  done
done
PATH="$farm" expect "without getent, the note says what was not checked" 0 'note: getent is not here, .*was NOT checked'
PATH="$farm" expect "without getent, the last line says it too" 0 "^install check.*accounts were NOT checked for group 10010"

# A tool that fails is named as the cause (#1634's review).
broken "jq on a rule" jq has 'has("caddy")' 0 'jq failed \(status 2\), so this rule was not judged .*: no caddy'
site_file="$install/swag-classbeat.subdomain.conf"
PROD_CHECK_SWAG_CONF="$site_file" broken "awk reading the site file" awk has 'function err(' 0 'cannot read it as nginx directives: awk \(or timeout\) failed \(status 2\)'
PROD_CHECK_SWAG_CONF="$site_file" broken "awk judging the site file" awk has 'nbad > 0' 0 'its directives could not be checked: awk \(or timeout\) failed \(status 2\)'
DB_REV=$'0026_plan_gates\n' REVS_OUT=$'0026_plan_gates.py\n' broken "grep in the rollback check" grep is 0026_plan_gates.py 0 \
  'could not be searched \(grep failed, status 2\)' --rollback-check 1.2.2
cp "$work/env.good" "$install/.env"
