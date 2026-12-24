# shellcheck shell=bash
# The real secret files on the server: group, mode and folder (#511).
# Sourced by check-prod-compose.sh, never run on its own; it shares that script's shell, variables and functions. Part of the check-prod-compose split (#763): no check lives here that is not in the original.
# --- The real secret files on the server (#511) ---------------------------------------------------
# Only the metadata of each file compose.prod.yaml names (stat: type, group number, mode); a file is
# never opened, and nothing but its name, mode and group number is printed. Each must be a regular
# file (not a link), group secrets_gid, readable by the group, not writable by it, nothing for
# others; the folder gives the group and others nothing (mode & 077 == 0, i.e. 2700; #517). Runs on
# the server: when the env file's COMPOSE_FILE names compose.prod.yaml (runbook section 5), or when
# PROD_CHECK_SECRETS_DIR names a folder to check.
# Every failure says what to run; the steps that need sudo are marked (an owner outside the group
# cannot set the group or the setgid bit on the folder, which is why the first install needs sudo
# once, runbook section 5).
check_secret_files() {   # check_secret_files DIR GID NAME...
  local d="$1" gid="$2" n st g a m ds s=secrets   # s: how a refusal names a file of the folder
  shift 2
  [[ "$d" -ef "$root/secrets" ]] || s="$d"
  [[ -d "$d" && ! -L "$d" ]] || fail "$d is not a folder (runbook section 5: mkdir secrets, then the one-time sudo step)" || return 1
  ds="$(stat -c '%g %a' "$d")" || fail "$d: stat failed" || return 1
  g="${ds% *}"; a="${ds#* }"
  (( (8#$a & 8#077) == 0 )) || fail "$d: mode $a gives the group or others access: chmod 2700 $d" || return 1
  [[ "$g" == "$gid" ]] \
    || fail "$d: group $g, must be $gid. One-time, needs sudo: sudo chgrp $gid $d && sudo chmod 2700 $d (runbook section 5)" || return 1
  (( (8#$a & 8#2000) != 0 )) \
    || fail "$d: mode $a has no setgid bit, so new files would not get group $gid. One-time, needs sudo: sudo chmod 2700 $d" || return 1
  for n in "$@"; do
    [[ ! -L "$d/$n" ]] || fail "$s/$n is a symbolic link: replace it with a regular file" || return 1
    [[ -f "$d/$n" || "$n" != oidc_* ]] || fail "$s/$n $player_file_hint" || return 1
    [[ -f "$d/$n" ]] || fail "$s/$n is missing: ( umask 027; install -m 640 /dev/null $s/$n ) for an empty one (runbook section 5)" || return 1
    st="$(stat -c '%g %a' "$d/$n")" || fail "$s/$n: stat failed" || return 1
    g="${st% *}"; a="${st#* }"; m=$(( 8#$a ))
    [[ "$g" == "$gid" ]] || fail "$s/$n: group $g, must be $gid: sudo chgrp $gid $s/$n (a file made in the folder gets it by itself)" || return 1
    (( (m & 8#007) == 0 )) || fail "$s/$n: mode $a is readable or writable by others: chmod 640 $s/$n" || return 1
    (( (m & 8#040) != 0 )) || fail "$s/$n: mode $a, the group must read it: chmod 640 $s/$n" || return 1
    (( (m & 8#030) == 0 )) || fail "$s/$n: mode $a, the group may only read it: chmod 640 $s/$n" || return 1
  done
}
# No account on the host has the secrets group (by number): it is for the containers only.
check_secrets_group() {   # check_secrets_group GID "$(getent group GID)" "$(getent passwd)"
  local gid="$1" grp="$2" pw="$3"
  local members primary
  members="$(cut -s -d: -f4 <<<"$grp")" || fail "the members of group $gid could not be read (cut failed)" || return 1
  [[ -z "$members" ]] || fail "group $gid has members on this host (it must have none)" || return 1
  primary="$(awk -F: -v g="$gid" '$4 == g { print "yes"; exit }' <<<"$pw")" \
    || fail "the accounts of this host could not be searched (awk failed)" || return 1
  [[ -z "$primary" ]] || fail "an account on this host has primary group $gid (it must have none)" || return 1
}
# The host's own group and account lists. getent's status 2 is "no such group", which is good.
check_host_group() {   # check_host_group GID
  local gid="$1" grp pw rc=0
  grp="$(getent group "$gid")" || rc=$?
  (( rc == 0 || rc == 2 )) || fail "could not ask this host for group $gid (getent failed)" || return 1
  pw="$(getent passwd)" || fail "could not list this host's accounts (getent failed)" || return 1
  check_secrets_group "$gid" "$grp" "$pw" || return 1
  [[ -n "$grp" ]] \
    || echo "check-prod-compose: note: group $gid has no name here; the number works anyway. To reserve it: sudo groupadd --system --gid $gid classbeat-secrets" >&2
}
unlisted() { fail "the names of the secrets could not be listed (jq or sort failed): run the check again"; }
sorted_names() { printf '%s\n' "$@" | LC_ALL=C sort -u; }
secret_names=()
lines_of secret_names jq -r '.secrets | keys[]' <<<"$shared" || { unlisted; exit 1; }
(( ${#secret_names[@]} >= 15 )) || { fail "compose.prod.yaml names fewer secrets than expected"; exit 1; }
# On the server, also every secret the owner's real render names (an overlay in COMPOSE_FILE, such as
# compose.prod.spotdown.yaml with spotdown_service_key, #1481); without that overlay nothing new is
# required. Names only: compose renders a file secret as its path.
# real_dirs: the folder each real render takes the secret files from, which is where `up` mounts them
# from (check_secret_mounts: every secret is <that folder>/<its name>). PROD_CHECK_SECRETS_DIR is
# checked too.
real_dirs=() check_dirs=()
for i in "${!real_jsons[@]}"; do
  lines_of own_names jq -r '.secrets // {} | keys[]' <<<"${real_jsons[i]}" || { unlisted; exit 1; }
  lines_of secret_names sorted_names "${secret_names[@]}" "${own_names[@]}" || { unlisted; exit 1; }
  d="$(jq -r '.secrets.app_secret_key.file // "" | rtrimstr("/app_secret_key")' <<<"${real_jsons[i]}")" && [[ -n "$d" ]] \
    || { fail "the folder of the secret files could not be read from the real render (jq failed)"; exit 1; }
  real_dirs[i]="$d"
  (( i > 0 )) && [[ "$d" == "${real_dirs[0]}" ]] || check_dirs+=("$d")
done
server_secrets=""
if [[ "$mode" == install ]]; then
  server_secrets="${real_dirs[0]}"
  [[ -z "${PROD_CHECK_SECRETS_DIR:-}" ]] || check_dirs+=("$PROD_CHECK_SECRETS_DIR")
elif [[ -n "${PROD_CHECK_SECRETS_DIR:-}" ]]; then
  server_secrets="$PROD_CHECK_SECRETS_DIR"; check_dirs=("$server_secrets")
elif [[ -f "$env_file" ]]; then
  n="$(env_vars "$env_file" | jq '.COMPOSE_FILE // "" | contains("compose.prod.yaml")')" \
    || { fail "$env_file could not be read for COMPOSE_FILE (docker compose or jq failed)"; exit 1; }
  [[ "$n" == false ]] || { server_secrets="$root/secrets"; check_dirs=("$server_secrets"); }
fi
if [[ -n "$server_secrets" ]]; then
  for d in "${check_dirs[@]}"; do
    check_secret_files "$d" "$secrets_gid" "${secret_names[@]}" || exit 1
  done
  owner_note="$owner_note; secrets/ files are group $secrets_gid, mode 640 or stricter"
  [[ "$server_secrets" -ef "$root/secrets" ]] || owner_note="$owner_note (in $server_secrets, where Compose takes them from)"
  if command -v getent >/dev/null; then
    check_host_group "$secrets_gid" || exit 1
  else
    echo "check-prod-compose: note: getent is not here, so whether an account of this host has group $secrets_gid was NOT checked: look in /etc/group and /etc/passwd yourself (runbook section 5)" >&2
    owner_note="$owner_note; the host's accounts were NOT checked for group $secrets_gid (no getent)"
  fi
else
  owner_note="$owner_note; no server secrets/ checked (not a compose.prod.yaml checkout)"
fi
if [[ $mode == repo ]]; then   # the self-tests and the checkout-only checks (ADR 0020)
# Self-test with throwaway empty files of this user's own group (no root needed to make them).
st_dir="$tmp/secret-files"
# The self-test covers every production secret, spotdown's (#1481) and the player's (#1640) overlay included.
lines_of secret_names jq -r '.secrets | keys[]' <<<"$spotdown"$'\n'"$player" || { unlisted; exit 1; }
[[ " ${secret_names[*]} " == *" spotdown_service_key "* ]] || { fail "compose.prod.spotdown.yaml names no spotdown_service_key"; exit 1; }
[[ " ${secret_names[*]} " == *" oidc_signing_keys "* ]] || { fail "compose.prod.player.yaml names no oidc_signing_keys"; exit 1; }
mygid="$(id -g)"
reset_secret_files() {
  rm -rf "$st_dir"; mkdir "$st_dir"; chmod 2700 "$st_dir"
  local n; for n in "${secret_names[@]}"; do install -m 640 /dev/null "$st_dir/$n"; done
  chgrp "$mygid" "$st_dir"/* 2>/dev/null || true
}
reset_secret_files
# Git Bash on NTFS has no Unix modes (chmod changes nothing): there the file self-test is skipped.
chmod 600 "$st_dir/app_secret_key"
st_mode="$(stat -c '%a' "$st_dir/app_secret_key")"
if [[ "$st_mode" != 600 ]]; then
  echo "check-prod-compose: no Unix file modes here: the secret file self-test was skipped" >&2
else
reset_secret_files
check_secret_files "$st_dir" "$mygid" "${secret_names[@]}" \
  || { echo "check-prod-compose: self-test: refused good secret files" >&2; exit 1; }
chmod 440 "$st_dir/app_secret_key"
check_secret_files "$st_dir" "$mygid" "${secret_names[@]}" \
  || { echo "check-prod-compose: self-test: refused a 440 secret file" >&2; exit 1; }
# shellcheck disable=SC2016  # each mutation is eval'd below, with $st_dir set
for m in 'chmod 644 "$st_dir/app_secret_key"' 'chmod 600 "$st_dir/connection_kek"' 'chmod 604 "$st_dir/smtp_password"' \
  'chmod 660 "$st_dir/database_password"' 'chmod 650 "$st_dir/postgres_password"' 'chmod 641 "$st_dir/anthropic_api_key"' \
  'rm "$st_dir/oauth_google_client_secret"' 'chmod 755 "$st_dir"' 'chmod 2701 "$st_dir"' 'chmod 2750 "$st_dir"' 'chmod 2710 "$st_dir"' 'chmod 2770 "$st_dir"' \
  'rm "$st_dir/turnstile_secret_key"; install -m 640 /dev/null "$tmp/outside"; ln -s "$tmp/outside" "$st_dir/turnstile_secret_key"' \
  'rm "$st_dir/deepseek_api_key"; mkdir -m 750 "$st_dir/deepseek_api_key"' \
  'rm "$st_dir/swedebeat_gateway_key"' 'chmod 644 "$st_dir/swedebeat_gateway_key"' \
  'rm "$st_dir/spotdown_service_key"' 'chmod 604 "$st_dir/spotdown_service_key"' 'chmod 660 "$st_dir/spotdown_service_key"' \
  'rm "$st_dir/oidc_signing_keys"' 'chmod 644 "$st_dir/oidc_signing_keys"' 'chmod 604 "$st_dir/oidc_pairwise_key"' \
  'chmod 660 "$st_dir/oidc_client_secret_hash"'; do
  reset_secret_files
  eval "$m"
  if (check_secret_files "$st_dir" "$mygid" "${secret_names[@]}" 2>/dev/null); then
    echo "check-prod-compose: self-test: accepted unsafe secret files: $m" >&2; exit 1
  fi
done
reset_secret_files
if (check_secret_files "$st_dir" "$((mygid + 1))" "${secret_names[@]}" 2>/dev/null); then
  echo "check-prod-compose: self-test: accepted secret files of another group" >&2; exit 1
fi
fi
check_secrets_group 10010 'classbeat-secrets:x:10010:' $'root:x:0:0::/root:/bin/sh\ndeploy:x:1000:1000::/home/deploy:/bin/bash' \
  || { echo "check-prod-compose: self-test: refused a memberless secrets group" >&2; exit 1; }
check_secrets_group 10010 '' 'root:x:0:0::/root:/bin/sh' \
  || { echo "check-prod-compose: self-test: refused a host without that group" >&2; exit 1; }
if (check_secrets_group 10010 'classbeat-secrets:x:10010:deploy' 'root:x:0:0::/root:/bin/sh' 2>/dev/null) \
  || (check_secrets_group 10010 '' $'svc:x:1001:10010::/home/svc:/bin/sh' 2>/dev/null); then
  echo "check-prod-compose: self-test: accepted a secrets group with an account in it" >&2; exit 1
fi

fi
