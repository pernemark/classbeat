# shellcheck shell=bash
# The player's sign-in provider and its events (compose.prod.player.yaml, ADR 0034 sections 1 and 2, #1640).
# Sourced by check-prod-compose.sh, never run on its own; it shares that script's shell, variables and functions.
#   check_player_parts      every render: with any piece of it, all of it, on the services that read it
#                           (check_player); no piece at all is compose.prod.yaml alone;
#   check_player_settings   install mode, each real render: no half set of settings, and the files they need
#                           are filled (size only: a file is never opened and nothing of it is printed).
# Which services read what. test_player_compose_settings.py holds the overlay to the settings code.
# shellcheck disable=SC2016  # jq variables, not shell ones
player_reads='
  {"oidc_client_secret_hash": ["web"], "oidc_pairwise_key": ["web"], "oidc_signing_keys": ["web","worker"]} as $files
  | {"CLASSBEAT_OIDC_PLAYER_CLIENT_ID": ["web","worker"], "CLASSBEAT_OIDC_PLAYER_REDIRECT_URI": ["web"],
     "CLASSBEAT_PLAYER_BASE_URL": ["worker"]} as $vars
  | def named: select(startswith("oidc_"));
    def variable: select(startswith("CLASSBEAT_OIDC_") or startswith("CLASSBEAT_PLAYER_"));
    # The services of $want that lack a name, and the others that have it.
    def misplaced($want; f): . as $r | $want | to_entries[] | .key as $n
      | [$r.services | to_entries[] | select(.value | [f] | index($n) != null) | .key] as $have
      | ((.value - $have) + ($have - .value))[] | "\(.) (\($n))"; '
check_player_parts() {   # check_player_parts [real]  (real: the owner's render, any setting)
  local present
  present="$(jq -r "$player_reads"'[(.secrets // {} | keys[] | named),
       (.services[] | (.secrets // [] | .[].source | named), (.environment // {} | keys[] | variable))] | length' \
    <<<"$J")" || fail "the rendered file could not be read for the player's sign-in" || return 1
  (( present == 0 )) && return 0
  check_player "${1:-}" || return 1
}
# shellcheck disable=SC2016  # jq variables, not shell ones
check_player() {
  rule "$player_reads"'[.secrets // {} | keys[] | named] as $d | (($files | keys) - $d) + ($d - ($files | keys)) | .[]' \
    "the player's sign-in has exactly the secret files of compose.prod.player.yaml" || return 1
  rule "$player_reads"'misplaced($files; .secrets // [] | .[].source)' \
    "oidc_client_secret_hash and oidc_pairwise_key belong to web only, oidc_signing_keys to web and worker only" || return 1
  rule "$player_reads"'misplaced($vars; .environment // {} | keys[])' \
    "the player's client id belongs to web and worker only, its redirect address to web only, its address to worker only" || return 1
  [[ -n "${1:-}" ]] || q --arg id "$player_id" --arg uri "$player_uri" --arg url "$player_url" \
    '[.services.web.environment, .services.worker.environment | .CLASSBEAT_OIDC_PLAYER_CLIENT_ID] == [$id, $id]
     and .services.web.environment.CLASSBEAT_OIDC_PLAYER_REDIRECT_URI == $uri
     and .services.worker.environment.CLASSBEAT_PLAYER_BASE_URL == $url' \
    || fail "the player's client id, redirect address and address come from their variables" || return 1
}
# compose.prod.yaml with compose.prod.player.yaml: the shared variant's rules, and the provider is there.
check_withplayer() {
  check_shared || return 1
  check_player || return 1
}

# After the name of a key file that is not there or empty (check_secret_files says it too): never "make an
# empty one", and the backup first.
player_file_hint="is missing or empty, and compose.prod.player.yaml is in COMPOSE_FILE: if this server ever had it, restore it from the backup of the secret files (a new oidc_pairwise_key orphans every player account, a new client secret must be handed over again); if not, make it as docs/runbooks/oidc-keys.md section 1 says; or, if nobody ever signed in to the player, take the file out of COMPOSE_FILE (runbook section 5f)"
# The settings are all there or all empty, and every file that they need holds something. "Empty" is what
# web and the worker take as not set. Prints one line, what is on, for the last line of the check.
check_player_settings() {   # check_player_settings RENDERED_JSON SECRETS_DIR ENV_FILE
  local state set_there n off="empty all three to keep it off" files=(oidc_pairwise_key)
  state="$(jq -r 'def set: tostring | test("\\S");
      if (.secrets // {} | has("oidc_signing_keys")) then
        [(.services.web.environment | .CLASSBEAT_OIDC_PLAYER_CLIENT_ID, .CLASSBEAT_OIDC_PLAYER_REDIRECT_URI),
         .services.worker.environment.CLASSBEAT_PLAYER_BASE_URL | . // "" | if set then "set" else "empty" end] | join(" ")
      else "none" end' <<<"$1" 2>/dev/null)" && [[ -n "$state" ]] \
    || fail "the real render could not be read (the player's sign-in)" || return 1
  if [[ "$state" == none ]]; then
    set_there="$(env_vars "$3" | jq -r '[to_entries[] | select(.key | IN("OIDC_PLAYER_CLIENT_ID","OIDC_PLAYER_REDIRECT_URI","PLAYER_BASE_URL"))
        | select(.value // "" | test("\\S")) | .key] | join(" and ")')" \
      || fail "$3 could not be read for the player's sign-in (docker compose or jq failed)" || return 1
    [[ -z "$set_there" ]] \
      || fail "$set_there in .env, but compose.prod.player.yaml is not in COMPOSE_FILE, so nothing reads it and nobody could sign in to the player: add the file to COMPOSE_FILE, or remove the setting (runbook section 5f)" \
      || return 1
    echo "the player's sign-in is off (compose.prod.player.yaml is not in COMPOSE_FILE)"
    return 0
  fi
  case "$state" in
    "set empty "*) fail "OIDC_PLAYER_CLIENT_ID is set in .env but OIDC_PLAYER_REDIRECT_URI is empty, so web would refuse to start: set both, or $off (runbook section 5f)" || return 1 ;;
    "empty set "*) fail "OIDC_PLAYER_REDIRECT_URI is set in .env but OIDC_PLAYER_CLIENT_ID is empty, so web would refuse to start: set both, or $off (runbook section 5f)" || return 1 ;;
    "empty empty set") fail "PLAYER_BASE_URL is set in .env but OIDC_PLAYER_CLIENT_ID and OIDC_PLAYER_REDIRECT_URI are empty, so the worker would refuse to start: set them too, or $off (runbook section 5f)" || return 1 ;;
    "set set "*) files+=(oidc_client_secret_hash oidc_signing_keys) ;;
  esac
  # web takes http only to a loopback host, which no player on another server has.
  [[ "$state" != "set set "* ]] || jq -e '.services.web.environment.CLASSBEAT_OIDC_PLAYER_REDIRECT_URI | startswith("https://")' <<<"$1" >/dev/null 2>&1 \
    || fail "OIDC_PLAYER_REDIRECT_URI in .env does not start with https://: write the player's address in full (runbook section 5f)" || return 1
  for n in "${files[@]}"; do
    [[ -s "$2/$n" ]] \
      || fail "secrets/$n $player_file_hint" || return 1
  done
  case "$state" in
    "set set set") echo "the player's sign-in and its events are on" ;;
    "set set empty") echo "the player's sign-in is on, its events are off (PLAYER_BASE_URL is empty)" ;;
    *) echo "the player's sign-in is off (its settings are empty)" ;;
  esac
}
