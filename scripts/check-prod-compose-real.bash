# shellcheck shell=bash
# The owner's real render: what `up` renders, from this shell and from one without its variables, and
# the rules on it (check_real). Sourced by check-prod-compose.sh, never run on its own; it shares that
# script's shell, variables and functions.

# One entry per render judged: the plain render, the one with every profile, and compose.prod.yaml's
# own render with the same settings (the values no other file may change).
real_jsons=() real_alls=() real_refs=()
shell_note=""

# add_real_render [NAME...]: one more render of the folder, with these variables of the shell unset.
# Compose's own error output is never printed, on this or any render (#616 review): it quotes the
# offending line of an env_file, so a secret file that does not parse as one (a `~` in a client
# secret, a JSON key, base64) would be printed. A fixed sentence instead; the owner can run
# `docker compose config -q` by hand to see Compose's message on their own terminal.
add_real_render() {
  local plain all ref how="with your .env"
  (( $# == 0 )) || how="without $* of your shell (an \`up\` from a shell without them: set them in .env, or unset them and run the check again)"
  plain="$(unset -- "$@"; docker compose config --format json 2>/dev/null)" \
    || { echo "check-prod-compose: docker compose config fails $how: a required variable is unset (CLASSBEAT_VERSION, CLASSBEAT_DOMAIN, PROXY_IP, SMTP_HOST, SMTP_SENDER) or a file in COMPOSE_FILE, or an env_file it names, does not parse (no env_file is allowed: remove it). Compose's message is not printed (it can quote a line of a secret file): run \`docker compose config -q\` yourself to read it" >&2; return 1; }
  # The same with every profile, for the allow-list (check_real, #610).
  all="$(unset -- "$@"; compose_json)" \
    || { [[ $? == 2 ]] || echo "check-prod-compose: docker compose --profile '*' config fails $how although the plain render passes: a service behind a profile needs a variable or file the others do not (run \`docker compose --profile '*' config -q\` yourself to read Compose's message; it is not printed here)" >&2; return 1; }
  # The same command as `up`'s, with compose.prod.yaml as the only file.
  ref="$(unset -- "$@"; COMPOSE_FILE=compose.prod.yaml docker compose --profile '*' config --format json 2>/dev/null)" \
    || { echo "check-prod-compose: compose.prod.yaml alone does not render $how (run \`docker compose -f compose.prod.yaml config -q\` yourself to read Compose's message)" >&2; return 1; }
  real_jsons+=("$plain"); real_alls+=("$all"); real_refs+=("$ref")
}

# The exported variables a render can depend on, into shell_reads: Compose's own (COMPOSE_*) and any
# that the compose files or the env files name. PATH, HOME, PWD and DOCKER_* are every shell's.
shell_reads=()
find_shell_reads() {
  local n f text more named exported=() own=() files=("$env_file" "$root/.env") listed=()
  # How Compose reads a variable of the shell: $N or ${N, a key without a value, or such a line.
  local reads='\$\{?[A-Za-z_][A-Za-z0-9_]*|"[A-Za-z_][A-Za-z0-9_]*": null|^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*[[:space:]]*$'
  shell_reads=()
  lines_of exported compgen -e || fail "the variables of your shell could not be listed" || return 1
  for n in "${exported[@]}"; do [[ "$n" != COMPOSE_* ]] || own+=("$n"); done
  text="$(raw_render)" || fail "the variables the compose files read could not be listed (docker compose failed)" || return 1
  if (( ${#own[@]} )); then   # the files COMPOSE_FILE names without the shell's
    more="$(unset -- "${own[@]}"; raw_render)" \
      || fail "docker compose config fails without ${own[*]} of your shell (an \`up\` from a shell without them: set them in .env, or unset them and run the check again)" \
      || return 1
    text+=$'\n'"$more"
  fi
  [[ -z "${COMPOSE_ENV_FILES-}" ]] || IFS=, read -r -a listed <<<"$COMPOSE_ENV_FILES"
  for f in "${files[@]}" "${listed[@]}"; do
    [[ -f "$f" ]] || continue
    more="$(cat -- "$f")" || fail "$f could not be read (cat failed)" || return 1
    text+=$'\n'"$more"
  done
  # A pipe: the env files' lines never go to a temporary file.
  named="$(printf '%s\n' "$text" | matching -oE "$reads" | matching -oE '[A-Za-z_][A-Za-z0-9_]*')" \
    || fail "the variables of your shell could not be searched (grep failed)" || return 1
  named=$'\n'"$named"$'\n'
  for n in "${exported[@]}"; do
    case "$n" in
      PATH|HOME|PWD|DOCKER_*) ;;
      COMPOSE_*) shell_reads+=("$n") ;;
      *) [[ "$named" != *$'\n'"$n"$'\n'* ]] || shell_reads+=("$n") ;;
    esac
  done
}

# The render from this shell and, where its variables change it, the one a shell without them gives.
render_real() {
  add_real_render || return 1
  find_shell_reads || return 1
  (( ${#shell_reads[@]} )) || return 0
  add_real_render "${shell_reads[@]}" || return 1
  if [[ "${real_jsons[1]}" == "${real_jsons[0]}" && "${real_alls[1]}" == "${real_alls[0]}" ]]; then
    unset 'real_jsons[1]' 'real_alls[1]' 'real_refs[1]'
  else
    shell_note="your shell's ${shell_reads[*]} change what Compose renders: checked with them and without"
    echo "check-prod-compose: note: your shell exports ${shell_reads[*]}; without them Compose renders something else. An \`up\` from a shell without them uses your .env alone, so both were checked. Put the settings in .env and unset them if that is not what you mean" >&2
  fi
}

# One addition of the owner's own is allowed, exactly as proton-bridge-smtp.md writes it:
# compose.bridge.yaml's read-only bind of ./smtp-ca/bridge.pem into web at /run/smtp-ca/bridge.pem, and
# the external network `bridge-mail` (any name) that web alone joins. Anything else is refused like in
# the dummy files. (Older Compose writes the short bind syntax with `bind: {create_host_path: true}`,
# newer with `{}`.)
# shellcheck disable=SC2016  # jq variables, not shell ones
strip_bridge='
  (.secrets.app_secret_key.file // "" | rtrimstr("/secrets/app_secret_key")) as $root
  | (.networks["bridge-mail"] // null) as $nw
  | (.services.web.volumes // []) as $vs
  | if $nw != null and ($nw | type) == "object" and (($nw | keys) - ["name","external","ipam"]) == []
        and $nw.external == true and ($nw.ipam // {}) == {} and ($nw.name | type) == "string" and $nw.name != ""
        and [.services | to_entries[] | select(.value.networks // {} | has("bridge-mail")) | .key] == ["web"]
        and .services.web.networks["bridge-mail"] == null
        and ($vs | length) == 1 and ($vs[0] | type) == "object"
        and (($vs[0] | keys) - ["type","source","target","read_only","bind"]) == []
        and $vs[0].type == "bind" and $root != "" and $vs[0].source == $root + "/smtp-ca/bridge.pem"
        and $vs[0].target == "/run/smtp-ca/bridge.pem" and $vs[0].read_only == true
        and (($vs[0].bind // {}) | . == {} or . == {"create_host_path": true})
    then del(.networks["bridge-mail"], .services.web.networks["bridge-mail"], .services.web.volumes)
    else . end'

# The values that compose.prod.yaml takes from your .env and no other file may set: the release's
# images, the public origin, the SMTP certificate path and the OAuth client ids. Compared with
# real_ref, compose.prod.yaml's own render; no value is printed.
# shellcheck disable=SC2016  # jq variables, not shell ones
check_real_values() {
  # Compared with the same .env and shell, so only another file can be the cause: not rule_where's list.
  local want rule_where=" (on your real render)"
  want="$(jq -c '["CLASSBEAT_PUBLIC_BASE_URL","CLASSBEAT_SMTP_CA_FILE","CLASSBEAT_OAUTH_GOOGLE_CLIENT_ID",
      "CLASSBEAT_OAUTH_GITHUB_CLIENT_ID","CLASSBEAT_OAUTH_MICROSOFT_CLIENT_ID","CLASSBEAT_OAUTH_VISIBLE_PROVIDERS"] as $names
    | if .services.web.image then .services | with_entries(.value = {image: .value.image,
        env: (.value.environment // {} | with_entries(select(.key | IN($names[]))))})
      else error("") end' <<<"${real_ref-}" 2>/dev/null)" && [[ -n "$want" ]] \
    || fail "compose.prod.yaml's own render could not be read, so your settings were not compared (jq failed?)" || return 1
  rule '.services | to_entries[] | select(.value.image != $w[.key].image) | .key' \
    "the image is not the release's, as compose.prod.yaml gives it from CLASSBEAT_VERSION in .env, so a file in COMPOSE_FILE sets it: remove the line from that file" \
    --argjson w "$want" || return 1
  rule '.services | to_entries[] | .key as $s | .value.environment // {} | to_entries[]
      | .key as $k | select($w[$s].env | has($k)) | select(.value != $w[$s].env[$k]) | "services.\($s).environment.\(.key)"' \
    "not what compose.prod.yaml gives from your .env, so a file in COMPOSE_FILE sets it: remove the line from that file and set CLASSBEAT_DOMAIN, SMTP_CA_FILE or OAUTH_* in .env" \
    --argjson w "$want" || return 1
}

# The owner's real render (#610, #598 review finding 2): compose.prod.yaml with the overlays
# COMPOSE_FILE names, the real .env and every profile, run through the rules of every render
# (check_stack, #1639), spotdown's (#1481) and the player's (#1640) when COMPOSE_FILE names their overlay, and check_real_values.
# Nothing here reads a secret file: compose renders a file secret as its path. Only key names, service
# names and rule messages are printed, never a value or a variable name the files do not set.
check_real() {
  J="$(jq "$strip_bridge" <<<"$J")" || fail "the real render could not be read" || return 1
  # What a file of the owner's own adds or moves is named first; then every rule of the stack.
  check_no_spotdown_hosted || return 1
  check_keys || return 1
  check_secret_mounts || return 1
  check_oauth || return 1
  check_stack || return 1
  check_spotdown_parts real || return 1   # the link to spotdown in COMPOSE_FILE: all of it (#1526)
  check_player_parts real || return 1     # the player's sign-in provider: the same (#1640)
  check_real_values || return 1
}
