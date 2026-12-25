# shellcheck shell=bash
# Every rule of the stack holds for the real render (#1639): what a file of COMPOSE_FILE, the folder of
# the secret files or a variable of the shell changes is judged. Sourced by test-install-check.sh after
# test-install-check-values.bash, whose `own_overlay`, `trusts` and `with_line` it uses.
cp "$work/env.good" "$install/.env"; mksecrets
# planted NAME YAML REFUSAL: one file of the owner's after compose.prod.yaml is refused for REFUSAL, and
# the refusal says that a file in COMPOSE_FILE may set it (GIVEN: that one does, and to remove the line).
planted() {   # planted NAME YAML REFUSAL [GIVEN]
  own_overlay "$2"
  expect "a file of the owner's: $1" 1 "$3.*COMPOSE_FILE ${4:-may set it}"
}
given='sets it: remove the line from that file.*\(on your real render\)$'
web_env() { printf 'services:\n  web:\n    environment:\n      %s: %s\n' "$1" "$2"; }
planted "web runs as dev" "$(web_env CLASSBEAT_ENVIRONMENT dev)" 'web: web, migrate and worker must run as prod'
planted "an http public origin" "$(web_env CLASSBEAT_PUBLIC_BASE_URL http://classbeat.example.org)" \
  'services\.web\.environment\.CLASSBEAT_PUBLIC_BASE_URL: not what compose\.prod\.yaml gives' "$given"
planted "another SMTP certificate path" "$(web_env CLASSBEAT_SMTP_CA_FILE /tmp/x.pem)" \
  'services\.web\.environment\.CLASSBEAT_SMTP_CA_FILE: not what compose\.prod\.yaml gives' "$given"
planted "a client id of its own" "$(web_env CLASSBEAT_OAUTH_GOOGLE_CLIENT_ID other)" \
  'services\.web\.environment\.CLASSBEAT_OAUTH_GOOGLE_CLIENT_ID: not what compose\.prod\.yaml gives' "$given"
planted "an older image on web" 'services:\n  web:\n    image: ghcr.io/pernemark/classbeat:0.4.0\n' \
  "web: the image is not the release's" "$given"
planted "another database image" 'services:\n  db:\n    image: ghcr.io/pernemark/classbeat-db:0.4.0\n' \
  "db: the image is not the release's" "$given"
planted "a writable web" 'services:\n  web:\n    read_only: false\n' 'web: web must be read-only'
planted "capabilities back on web" 'services:\n  web:\n    cap_drop: !reset []\n' 'web: web and worker drop every capability'
planted "new privileges on the worker" 'services:\n  worker:\n    security_opt: !reset []\n' 'worker: web and worker drop every capability'
planted "a backend with a route out" 'networks:\n  backend:\n    internal: false\n' 'the backend network must be internal'
planted "db on the proxy network" 'services:\n  db:\n    networks: [proxy]\n' 'db: db, migrate and db-functions live on backend only'
planted "the worker on the proxy network" 'services:\n  worker:\n    networks: [proxy]\n' 'worker: worker joins backend and egress only'
planted "the worker on web-out" 'services:\n  worker:\n    networks: [web-out]\n' 'worker joins backend and egress only'
planted "another web-out subnet" 'networks:\n  web-out:\n    ipam: !override\n      config:\n        - subnet: 172.29.81.0/24\n          gateway: 172.29.81.1\n' \
  'web-out keeps its fixed subnet'
planted "the superuser password on the worker" 'services:\n  worker:\n    secrets: [postgres_password]\n' \
  'worker: postgres_password belongs to db and db-functions only'
planted "a model key on web" 'services:\n  web:\n    secrets: [anthropic_api_key]\n' 'web: web must not mount a model key'
planted "the maint password on the worker" 'services:\n  worker:\n    secrets: [database_maint_password]\n' \
  'worker: worker must not mount the maint password'
planted "no healthcheck on web" 'services:\n  web:\n    healthcheck: !reset null\n' 'web: web and db need their healthchecks'
planted "no log rotation on db" 'services:\n  db:\n    logging: !override {driver: json-file}\n' 'db: every service needs log rotation'
planted "a client secret taken from web" 'services:\n  web:\n    secrets: !override\n      - database_password\n      - app_secret_key\n      - connection_kek\n      - database_maint_password\n      - smtp_password\n      - swedebeat_gateway_key\n      - turnstile_secret_key\n' \
  'web must mount oauth_google_client_secret'
planted "a published database" 'services:\n  db:\n    ports: ["127.0.0.1:5432:5432"]\n' 'db: only web may publish a port'
planted "the gateway key on migrate" 'services:\n  migrate:\n    secrets: [swedebeat_gateway_key]\n' \
  'migrate: swedebeat_gateway_key belongs to web and worker only'
planted "the Turnstile secret on the worker" 'services:\n  worker:\n    secrets: [turnstile_secret_key]\n' \
  'worker: turnstile_secret_key belongs to web only'
planted "a second volume" 'services:\n  db:\n    volumes: ["more:/more"]\nvolumes:\n  more: {}\n' 'the only named volume is db-data'
planted "the retired SwedeBeat secret" 'services:\n  web:\n    secrets: [swedebeat_app]\nsecrets:\n  swedebeat_app:\n    file: ./secrets/swedebeat_app\n' \
  'no secret is named swedebeat_app'
rm -f "$install/compose.extra.yaml"

# What the runbook lets an owner change still passes.
with_line 'PROXY_NETWORK=swag-net' 'SIGNUP_MODE=open' 'ADMIN_EMAILS=a@example.org' 'SMTP_PORT=465' 'SMTP_TLS=tls' \
  'SMTP_USERNAME=u' 'MAIL_SUPPORT_ADDRESS=s@example.org' 'CONNECTION_KEK_ID=kek-2' 'MODEL_PROVIDER=anthropic' \
  'DEEPSEEK_ENABLED=true' 'SWEDEBEAT_ENABLED=true' 'SWEDEBEAT_GATEWAY_URL=http://192.168.1.222:7355' \
  'SWEDEBEAT_STUDIO=design,mowl' 'SONG_PICKING=true' 'COMPOSER_FLOW=true' 'SKETCH_WITHOUT_MOWL=never' 'MOWL_LISTING_LAG_SECONDS=60' \
  'SPOTIFY_LISTING_LAG_SECONDS=60' 'WORKER_CONCURRENCY=4' 'MOWL_QR_ENABLED=false' 'LOCALES=en' 'PASSKEYS=true' \
  'WEBAUTHN_RP_ID=classbeat.example.org' 'OAUTH_GOOGLE_CLIENT_ID=id-1' 'OAUTH_GITHUB_CLIENT_ID=id-2' \
  'OAUTH_MICROSOFT_CLIENT_ID=id-3' 'OAUTH_VISIBLE_PROVIDERS=google,github' 'WEB_CPUS=1' 'WEB_MEMORY=2g' \
  'WORKER_CPUS=1' 'WORKER_MEMORY=4g'
expect "good: every setting of the runbook changed" 0 '^install check'

# The secret files are checked where the render takes them from.
moved="$install/elsewhere/secrets"
secret_overlay='secrets:\n'
for n in "${names[@]}"; do secret_overlay+="  $n:\n    file: ./elsewhere/secrets/$n\n"; done
mkmoved() {
  rm -rf "$install/elsewhere"; mkdir -p "$install/elsewhere"; cp -a "$install/secrets" "$moved"
  as_root chgrp "$gid" "$moved" "$moved"/*; as_root chmod 2700 "$moved"
}
own_overlay "$secret_overlay"; mkmoved
expect "good: the secret files in another folder" 0 "^install check.*in $moved, where Compose takes them from"
chmod 644 "$moved/connection_kek"
expect "another folder: a file others can read" 1 "chmod 640 $moved/connection_kek"
mkmoved; chmod 750 "$moved"
expect "another folder: a folder the group can enter" 1 "$moved: mode .* gives the group or others access"
mkmoved; : > "$moved/turnstile_secret_key"
expect "another folder: an empty Turnstile key there" 1 'turnstile_secret_key is missing or empty'
rm -rf "$install/elsewhere" "$install/compose.extra.yaml"

# A variable of the shell: what Compose renders with it and without it are both judged.
cp "$work/env.good" "$install/.env"
out="$(PROXY_IP=172.29.90.10 run_check)" && ! grep -q 'your shell' <<<"$out" \
  && ok "shell: the same value as .env gives no note" || bad "shell: same value: $(tail -3 <<<"$out")"
PROXY_IP=172.29.90.11 expect "shell: another PROXY_IP is named" 0 'note: your shell exports .*PROXY_IP'
PROXY_IP=172.29.90.11 expect "shell: and the last line says so" 0 "^install check.*your shell's .*PROXY_IP change what Compose renders"
with_proxy_ip PROXY_IP=8.8.8.8
PROXY_IP=172.29.90.10 expect "shell: PROXY_IP hides a bad one in .env" 1 'must be one private IPv4'
PROXY_IP=172.29.90.10 expect "shell: and the refusal says which render" 1 'that is the render without .*PROXY_IP of your shell'
with_line 'SWEDEBEAT_ENABLED=false'; sed -i '/^CLASSBEAT_VERSION=/d' "$install/.env"
CLASSBEAT_VERSION=1.2.3 expect "shell: a required variable only there" 1 'config fails without .*CLASSBEAT_VERSION of your shell'
cp "$work/env.good" "$install/.env"
# COMPOSE_FILE of the shell hides the files .env names.
trusts 8.8.8.8
COMPOSE_FILE=compose.prod.yaml expect "shell: COMPOSE_FILE hides a file of .env's" 1 'CLASSBEAT_TRUSTED_PROXIES must be one private'
# A variable only a file of the owner's reads.
own_overlay 'services:\n  web:\n    environment:\n      CLASSBEAT_ENVIRONMENT: ${OWN_STAGE:-dev}\n'
OWN_STAGE=prod expect "shell: a variable a file of the owner's reads" 1 'web, migrate and worker must run as prod'
rm -f "$install/compose.extra.yaml"
# COMPOSE_ENV_FILES replaces .env: its files get the env file rules, and .env is still judged. (COMPOSE_FILE
# too: not every Compose reads it from a listed file.)
cp "$work/env.good" "$work/env.listed"; cp "$work/env.good" "$install/.env"
echo "OAUTH_GOOGLE_CLIENT_SECRET=$canary" >> "$work/env.listed"
COMPOSE_FILE=compose.prod.yaml COMPOSE_ENV_FILES="$work/env.listed" expect "shell: a client secret in a listed env file" 1 'env\.listed holds a \*CLIENT_SECRET\*'
cp "$work/env.good" "$work/env.listed"; with_proxy_ip PROXY_IP=8.8.8.8
COMPOSE_FILE=compose.prod.yaml COMPOSE_ENV_FILES="$work/env.listed" expect "shell: COMPOSE_ENV_FILES hides .env" 1 'PROXY_IP must be one private|must be one private IPv4'
cp "$work/env.good" "$install/.env"
COMPOSE_PROJECT_NAME=classbeat-restore expect "shell: another project name (restore)" 0 '^install check.*COMPOSE_PROJECT_NAME'
# Listing the shell's variables fails closed.
PROXY_IP=172.29.90.11 broken "searching the shell's variables" grep has '"[A-Za-z_]' 0 'the variables of your shell could not be searched'
broken "compose.prod.yaml's own values" jq has 'IN($names[])' 0 "own render could not be read"

broken "the rules of the stack" jq has 'def names(f)' 0 'the rules of the stack were not judged'
broken "the folder of the secret files" jq is '.secrets.app_secret_key.file // "" | rtrimstr("/app_secret_key")' 0 \
  'the folder of the secret files could not be read'
broken "listing what the compose files read" docker has --no-interpolate 3 'the variables the compose files read could not be listed'
mkdir "$work/no-ref"
cat > "$work/no-ref/docker" <<STUB
#!/usr/bin/env bash
[[ "\${COMPOSE_FILE-}" != compose.prod.yaml || "\$*" != *--profile* ]] || exit 1
exec "$real_docker" "\$@"
STUB
chmod +x "$work/no-ref/docker"
PATH="$work/no-ref:$PATH" expect "compose.prod.yaml's own render fails" 1 'compose\.prod\.yaml alone does not render'

# The swag comparison says what to change (#1637's review).
trusts 172.29.90.20
expect "swag not visible: compare what web trusts" 0 "compare web's trusted proxy with .docker inspect"
PATH="$stub:$PATH" SWAG_OUT='172.29.90.10 ' expect "a mismatch: change the line in that file" 1 \
  'change the line in that file, or remove it so that PROXY_IP applies'
rm -f "$install/compose.extra.yaml"; cp "$work/env.good" "$install/.env"
sed 's/^PROXY_IP=.*/PROXY_IP=172.29.90.11/' "$work/env.good" > "$work/env.other"
PATH="$stub:$PATH" SWAG_OUT='172.29.90.11 ' PROD_CHECK_ENV_FILE="$work/env.other" \
  expect "another env file is no file in COMPOSE_FILE" 1 'PROXY_IP is 172\.29\.90\.10 but the running swag container'
