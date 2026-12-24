# shellcheck shell=bash
# The player's sign-in provider in an install folder (#1640): off unless COMPOSE_FILE names its overlay,
# no half set of settings, and its key files like every secret file. Sourced by test-install-check.sh after
# test-install-check-values.bash, whose `with_line` and `own_overlay` it uses.
cp "$work/env.good" "$install/.env"; mksecrets
oidc_files=(oidc_client_secret_hash oidc_pairwise_key oidc_signing_keys)
p_id='OIDC_PLAYER_CLIENT_ID=player-check-id'
p_uri='OIDC_PLAYER_REDIRECT_URI=https://player.example.test/api/site/sign-in/classbeat/callback'
p_url='PLAYER_BASE_URL=https://player.example.test'
with_player() {   # with_player [LINE...]: the good .env with the overlay and these lines
  with_line "$@"
  sed -i 's/^COMPOSE_FILE=.*/COMPOSE_FILE=compose.prod.yaml:compose.prod.player.yaml/' "$install/.env"
}
mkplayer() {   # the three files, each with the canary that `expect` looks for in every output
  local n; for n in "${oidc_files[@]}"; do
    rm -f "$install/secrets/$n"; install -m 640 /dev/null "$install/secrets/$n"
    printf '%s-%s' "$canary" "$n" > "$install/secrets/$n"; as_root chgrp "$gid" "$install/secrets/$n"
  done
}
# An installation that uses none of it: no new file, no new setting, no warning (AC2).
for n in "${oidc_files[@]}"; do [ ! -e "$install/secrets/$n" ] || bad "the install fixture already holds $n"; done
expect "player: none of it, the check passes and says off" 0 "^install check.*the player's sign-in is off \(compose\.prod\.player\.yaml is not in COMPOSE_FILE\)"
# The overlay without its files, then with them.
with_player "$p_id" "$p_uri" "$p_url"
expect "player: the overlay without the key files" 1 'secrets/oidc_client_secret_hash is missing or empty, .*: if this server ever had it, restore it from the backup'
mkplayer
expect "player: the whole of it" 0 "^install check.*the player's sign-in and its events are on"
PATH="$stub:$PATH" PROBE_REAL="$install/secrets" expect "player: --probe asks for the key files" 0 '^web: oidc_signing_keys OK' --probe
with_player "$p_id" "$p_uri"
expect "player: signing in before the events" 0 "^install check.*sign-in is on, its events are off"
with_player
expect "player: switched off, the overlay stays" 0 "^install check.*sign-in is off \(its settings are empty\)"
# Half a set.
with_player "$p_id"
expect "player: the client id alone" 1 'OIDC_PLAYER_REDIRECT_URI is empty, so web would refuse to start.*section 5f'
with_player "$p_uri" "$p_url"
expect "player: no client id" 1 'OIDC_PLAYER_CLIENT_ID is empty, so web would refuse to start.*section 5f'
with_player "$p_url"
expect "player: the player's address alone" 1 'so the worker would refuse to start.*section 5f'
with_player "$p_id" "${p_uri/https:/http:}"
expect "player: a redirect address without https" 1 'OIDC_PLAYER_REDIRECT_URI in \.env does not start with https://'
with_line "$p_id" "$p_uri"
expect "player: the settings without the overlay" 1 'OIDC_PLAYER_CLIENT_ID and OIDC_PLAYER_REDIRECT_URI in \.env, but compose\.prod\.player\.yaml is not in COMPOSE_FILE'
with_player "$p_id" "$p_uri" "CLASSBEAT_PLAYER_BASE_URL=$canary"
expect "player: a CLASSBEAT_ name in .env warns" 0 'warning: .*sets CLASSBEAT_PLAYER_BASE_URL, .*it reads PLAYER_BASE_URL'
# The key files: filled, and with the group and mode of every secret.
with_player "$p_id" "$p_uri" "$p_url"
for n in "${oidc_files[@]}"; do
  : > "$install/secrets/$n"
  expect "player: an empty $n" 1 "secrets/$n is missing or empty, .*restore it from the backup.*oidc-keys\.md section 1"
  mkplayer; chmod 644 "$install/secrets/$n"
  expect "player: $n readable by others" 1 "chmod 640 secrets/$n"
  mkplayer; as_root chgrp 0 "$install/secrets/$n"
  expect "player: $n of another group" 1 "sudo chgrp 10010 secrets/$n"
  mkplayer
done
# A file of the owner's own that gives a key to another service (the real render).
own_player() { own_overlay "$1"; sed -i 's/^COMPOSE_FILE=.*/COMPOSE_FILE=compose.prod.yaml:compose.prod.player.yaml:compose.extra.yaml/' "$install/.env"; printf '%s\n' "$p_id" "$p_uri" >> "$install/.env"; }
own_player 'services:\n  worker:\n    secrets: [oidc_pairwise_key]\n'
expect "player: the pairwise key on the worker" 1 'worker \(oidc_pairwise_key\): .*COMPOSE_FILE may set it'
own_player 'services:\n  migrate:\n    secrets: [oidc_signing_keys]\n'
expect "player: the signing keys on migrate" 1 'migrate \(oidc_signing_keys\): .*COMPOSE_FILE may set it'
rm -f "$install/compose.extra.yaml"
# A tool that fails is a refusal.
with_player "$p_id" "$p_uri"
broken "the player's pieces" jq has 'variable))] | length' 0 "could not be read for the player's sign-in"
broken "the player's settings" jq has 'def set:' 0 "the real render could not be read \(the player's sign-in\)"
cp "$work/env.good" "$install/.env"
broken "the player's settings in .env" jq has 'IN("OIDC_PLAYER_CLIENT_ID"' 0 "could not be read for the player's sign-in"
mksecrets
