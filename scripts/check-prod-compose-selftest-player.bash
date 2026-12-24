# shellcheck shell=bash
# Self-test of the player's sign-in provider (repo mode, #1640): every unsafe shape is refused, each for its own reason.
# Sourced by check-prod-compose.sh after check-prod-compose-selftest-compose.bash (expect_refused,
# expect_accepted, deny); never run on its own; it shares that script's shell, variables and functions.
# shellcheck disable=SC2154  # deny and hosted come from the other self-tests
for e in "${deny[@]}" "${hosted[@]}"; do expect_refused withplayer "$player" "${e#*|}" "${e%%|*}"; done
expect_accepted withplayer "$player" '.'
expect_accepted real "$player" '.'
files_where='oidc_client_secret_hash and oidc_pairwise_key belong to web only'
exact='exactly the secret files of compose.prod.player.yaml'
drop() { printf '.services.%s.secrets |= map(select(.source != "%s"))' "$1" "$2"; }
add() { printf '.services["%s"].secrets += [{"source":"%s"}]' "$1" "$2"; }
# Which file reaches which service, on the dummy and on the owner's real render.
for v in withplayer real; do
  for n in oidc_client_secret_hash oidc_pairwise_key; do
    expect_refused "$v" "$player" "$(add worker "$n")" "worker ($n): $files_where"
    expect_refused "$v" "$player" "$(drop web "$n")" "web ($n): $files_where"
  done
  for svc in db migrate db-functions; do
    expect_refused "$v" "$player" "$(add "$svc" oidc_signing_keys)" "$svc (oidc_signing_keys): $files_where"
  done
  expect_refused "$v" "$player" "$(drop web oidc_signing_keys)" "web (oidc_signing_keys): $files_where"
  expect_refused "$v" "$player" "$(drop worker oidc_signing_keys)" "worker (oidc_signing_keys): $files_where"
  expect_refused "$v" "$player" 'del(.secrets.oidc_pairwise_key)' "oidc_pairwise_key: the player's sign-in has $exact"
  expect_refused "$v" "$player" '.secrets.oidc_spare = {"file": (.secrets.app_secret_key.file | rtrimstr("app_secret_key") + "oidc_spare")}' "$exact"
  expect_refused "$v" "$player" '.secrets.oidc_signing_keys.file = "/etc/hostname"' 'each secret is the file secrets/<its own name>'
  expect_refused "$v" "$player" '.secrets.oidc_signing_keys = {"environment":"X"}' 'secrets.oidc_signing_keys.environment'
  expect_refused "$v" "$player" '.services.web.secrets |= map(if .source == "oidc_signing_keys" then .target = "/tmp/k" else . end)' 'each secret is mounted at its own name'
  # Which setting reaches which service.
  expect_refused "$v" "$player" '.services.web.environment.CLASSBEAT_PLAYER_BASE_URL = "https://player.example.test"' 'services.web.environment: 1 variable'
  expect_refused "$v" "$player" '.services.worker.environment.CLASSBEAT_OIDC_PLAYER_REDIRECT_URI = "x"' 'services.worker.environment: 1 variable'
  expect_refused "$v" "$player" '.services.migrate.environment.CLASSBEAT_OIDC_PLAYER_CLIENT_ID = "x"' 'services.migrate.environment: 1 variable'
  expect_refused "$v" "$player" '.services.web.environment.CLASSBEAT_OIDC_SIGNING_KEYS = "x"' 'services.web.environment: 1 variable'
  expect_refused "$v" "$player" 'del(.services.web.environment.CLASSBEAT_OIDC_PLAYER_REDIRECT_URI)' 'web.environment lacks CLASSBEAT_OIDC_PLAYER_REDIRECT_URI'
  expect_refused "$v" "$player" 'del(.services.worker.environment.CLASSBEAT_OIDC_PLAYER_CLIENT_ID)' 'worker.environment lacks CLASSBEAT_OIDC_PLAYER_CLIENT_ID'
done
# check_player's own rule on the settings, which check_keys refuses first on a whole render.
settings_where="redirect address to web only"
for m in '.services.web.environment.CLASSBEAT_PLAYER_BASE_URL = ""' '.services.db.environment.CLASSBEAT_OIDC_PLAYER_CLIENT_ID = ""' \
  'del(.services.worker.environment.CLASSBEAT_PLAYER_BASE_URL)' '.services.worker.environment.CLASSBEAT_OIDC_PLAYER_REDIRECT_URI = ""'; do
  expect_refused player_parts "$player" "$m" "$settings_where"
done
# The dummy render's values come from the variables; the owner's are the owner's.
expect_refused withplayer "$player" '.services.web.environment.CLASSBEAT_OIDC_PLAYER_REDIRECT_URI = "https://x.example.test/"' 'come from their variables'
expect_refused withplayer "$player" '.services.worker.environment.CLASSBEAT_OIDC_PLAYER_CLIENT_ID = "other"' 'come from their variables'
# Without the overlay, any one piece is refused: all of it or none of it.
one_file='.secrets.oidc_signing_keys = {"file": (.secrets.app_secret_key.file | rtrimstr("app_secret_key") + "oidc_signing_keys")}'
for v in shared real; do
  expect_refused "$v" "$shared" "$one_file" 'environment lacks CLASSBEAT_OIDC_PLAYER_CLIENT_ID'
  expect_refused "$v" "$shared" '.services.web.environment.CLASSBEAT_OIDC_PLAYER_CLIENT_ID = "x"' 'services.web.environment: 1 variable'
  expect_refused "$v" "$shared" "${one_file//oidc_signing_keys/oidc_pairwise_key} | $(add web oidc_pairwise_key)" "$exact"
done
expect_refused player_parts "$shared" "$one_file" "$exact"
# The settings and the files' sizes (install mode). The files hold a canary, which no output may show.
ps_dir="$tmp/player-files"; mkdir "$ps_dir"
ps_canary="player-canary-$RANDOM$RANDOM"
printf 'SMTP_HOST=h\n' > "$tmp/player.env"
ps_expect() {   # ps_expect WANT(ok|refused) PATTERN ID URI URL [EMPTY_FILE...]
  local want="$1" pat="$2" j rc=0 out n
  j="$(jq -n --arg id "$3" --arg uri "$4" --arg url "$5" '{secrets: {oidc_signing_keys: {}}, services: {
    web: {environment: {CLASSBEAT_OIDC_PLAYER_CLIENT_ID: $id, CLASSBEAT_OIDC_PLAYER_REDIRECT_URI: $uri}},
    worker: {environment: {CLASSBEAT_OIDC_PLAYER_CLIENT_ID: $id, CLASSBEAT_PLAYER_BASE_URL: $url}}}}')"
  shift 5
  for n in oidc_client_secret_hash oidc_pairwise_key oidc_signing_keys; do printf '%s' "$ps_canary" > "$ps_dir/$n"; done
  for n in "$@"; do : > "$ps_dir/$n"; done
  out="$( (check_player_settings "$j" "$ps_dir" "$tmp/player.env") 2>&1)" || rc=$?
  if [[ "$want" == ok && "$rc" != 0 ]] || [[ "$want" == refused && "$rc" == 0 ]] || ! grep -qF -- "$pat" <<<"$out" \
    || grep -qE -- "$ps_canary|check-id|example\.test" <<<"$out"; then
    echo "check-prod-compose: self-test: the player's settings: wanted $want and '$pat' (rc $rc; or a value was printed)" >&2; exit 1
  fi
}
ps_uri=https://player.example.test/cb ps_url=https://player.example.test
ps_expect ok 'sign-in and its events are on' check-id "$ps_uri" "$ps_url"
ps_expect ok 'its events are off (PLAYER_BASE_URL is empty)' check-id "$ps_uri" ''
ps_expect ok 'sign-in is off (its settings are empty)' '' '' '' oidc_client_secret_hash oidc_signing_keys
ps_expect refused 'OIDC_PLAYER_REDIRECT_URI is empty, so web would refuse to start' check-id '' ''
ps_expect refused 'OIDC_PLAYER_REDIRECT_URI is empty, so web would refuse to start' check-id ' ' "$ps_url"
ps_expect refused 'OIDC_PLAYER_CLIENT_ID is empty, so web would refuse to start' '' "$ps_uri" "$ps_url"
ps_expect refused 'so the worker would refuse to start' '' '' "$ps_url"
ps_expect refused 'OIDC_PLAYER_REDIRECT_URI in .env does not start with https://' check-id "http://player.example.test/cb" "$ps_url"
for n in oidc_client_secret_hash oidc_pairwise_key oidc_signing_keys; do
  ps_expect refused "secrets/$n is missing or empty, and compose.prod.player.yaml is in COMPOSE_FILE: if this server ever had it, restore it from the backup" check-id "$ps_uri" "$ps_url" "$n"
done
ps_expect refused 'secrets/oidc_pairwise_key is missing or empty' '' '' '' oidc_pairwise_key
if (check_player_settings 'not json' "$ps_dir" "$tmp/player.env") >"$tmp/ps-bad" 2>&1 || ! grep -q "could not be read (the player's sign-in)" "$tmp/ps-bad"; then
  echo "check-prod-compose: self-test: an unreadable render was not refused as unreadable (the player's sign-in)" >&2; exit 1
fi
