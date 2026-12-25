# shellcheck shell=bash
# The rules' helpers and the allow-list of compose keys, variables and networks.
# Sourced by check-prod-compose.sh, never run on its own; it shares that script's shell, variables and functions. Part of the check-prod-compose split (#763): no check lives here that is not in the original.
J=""
jq_failed=""
rule_where=""   # added to a refusal on the owner's real render: where the cause may be
fail() { local why="$jq_failed"; jq_failed=""; echo "check-prod-compose: $why$*$rule_where" >&2; return 1; }
# A rule on $J: jq -e's status 1 is "the rule is broken". Any other failure is jq's own, which the next
# refusal says before the rule's words; jq's message is not printed (it can quote a value).
q() {
  local rc=0
  jq_failed=""
  jq -e "$@" <<<"$J" >/dev/null 2>&1 || rc=$?
  (( rc <= 1 )) || jq_failed="jq failed (status $rc), so this rule was not judged (run the check again): "
  return "$rc"
}
# rule FILTER MESSAGE [jq options]: FILTER gives what breaks the rule on $J, one name each (none: it
# holds), and the refusal starts with the names. A jq failure is a refusal too: the answer starts with
# "=" only when jq judged the rule.
rule() {
  local filter="$1" msg="$2" bad rc=0
  shift 2
  bad="$(jq -r "$@" "\"=\" + ([$filter] | unique | join(\", \"))" <<<"$J" 2>/dev/null)" || rc=$?
  if (( rc != 0 )) || [[ "$bad" != =* ]]; then
    jq_failed="jq failed (status $rc), so this rule was not judged (run the check again): "
    fail "$msg"; return 1
  fi
  [[ "$bad" == "=" ]] || fail "${bad#=}: $msg"
}

# A command's status is checked before its output is used (#1631): `< <(...)` and a pipe under `if`
# drop it, so a command that failed would read as "nothing there".
# lines_of ARRAY COMMAND...: the output lines of COMMAND into ARRAY (an empty line is one); 1 when it fails.
lines_of() {
  local -n lines_into="$1"
  local out
  shift
  lines_into=()
  out="$("$@" && echo .)" || return 1
  out="${out%.}"
  [[ -z "$out" ]] || mapfile -t lines_into <<<"${out%$'\n'}"
}
# grep, for which status 1 is "no line" and not a failure. A search counts (-c) or keeps the lines.
matching() { grep "$@" || [[ $? == 1 ]]; }

# One private IPv4 address (10/8, 172.16/12, 192.168/16), surrounding blanks aside as the app strips
# them: never a range, a list, a name, an IPv6 or a public address (#495).
proxy_ip_ok() {
  local v="$1" o
  v="${v#"${v%%[![:space:]]*}"}"; v="${v%"${v##*[![:space:]]}"}"
  [[ "$v" =~ ^(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})$ ]] || return 1
  for o in "${BASH_REMATCH[@]:1}"; do (( o <= 255 )) || return 1; done
  local a="${BASH_REMATCH[1]}" b="${BASH_REMATCH[2]}"
  (( a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168) ))
}

# Default deny (#517, after the #512 reviews B1 to B5 found one channel after another). Every key of
# the rendered file (rendered with every profile) must be on this allow-list, which is exactly what
# compose.prod.yaml and its two overlays use today: at the top level, per service BY NAME (a new
# service is refused) and in each nested block. Anything else is refused by its name: configs,
# post_start and pre_stop, profiles, pid, ipc, privileged, cap_add, devices, volumes_from, userns_mode,
# cgroup, cgroup_parent, uts, runtime, gpus, provider, env_file, a bind or a driver option on a
# volume, a key Compose adds later. Adding a key or a service to the production files needs a change
# here, reviewed with it (runbook section 13). The value checks below and in check_secret_mounts still
# apply to the allowed keys. The render drops env_file but copies its variables into `environment`,
# which is allowed by variable name per service (#610), and keeps label_file and profiles (refused here);
# include and extends are resolved into it. check_prod_file_text is a fast lint of the files' text for the
# same keys, not the check: a quoted or explicit (`? env_file`) key gets past a line match. Top-level
# networks are allowed by key too (#598 review finding 5).
# shellcheck disable=SC2016  # jq variables, not shell ones
check_keys() {
  local bad
  bad="$(jq -r '
    def allowed_services: {
      "db": ["command","entrypoint","environment","group_add","healthcheck","image","logging","networks",
             "restart","secrets","user","volumes"],
      "db-functions": ["command","depends_on","entrypoint","group_add","image","logging","networks","restart",
             "secrets","tmpfs","user"],
      "migrate": ["cap_drop","command","depends_on","entrypoint","environment","group_add","image","logging",
             "networks","restart","secrets","security_opt"],
      "web": ["cap_drop","command","cpus","depends_on","entrypoint","environment","expose","group_add","healthcheck",
             "image","logging","mem_limit","networks","ports","read_only","restart","secrets","security_opt","tmpfs"],
      "worker": ["cap_drop","command","cpus","depends_on","entrypoint","environment","group_add","image","logging",
             "mem_limit","networks","restart","secrets","security_opt","stop_grace_period"]
    };
    # The keys of $o that are not in $allowed, named with their path; a non-mapping is refused whole.
    def extra($o; $allowed; $where):
      if $o == null then empty
      elif ($o | type) != "object" then "\($where) (not a mapping)"
      else ($o | keys - $allowed)[] | "\($where).\(.)" end;
    ((keys | map(select(startswith("x-") | not))) - ["name","services","networks","volumes","secrets"])[],
    (.services | to_entries[] | .key as $n | .value as $v
      | if (allowed_services | has($n)) | not then "services.\($n)"
        else
          extra($v; allowed_services[$n]; "services.\($n)"),
          ($v.secrets // [] | .[] | extra(.; ["source","target"]; "services.\($n).secrets[]")),
          ($v.volumes // [] | .[] | extra(.; ["type","source","target","volume"]; "services.\($n).volumes[]"),
             extra(.volume; []; "services.\($n).volumes[].volume")),
          extra($v.healthcheck; ["test","interval","timeout","retries","start_period"]; "services.\($n).healthcheck"),
          extra($v.logging; ["driver","options"]; "services.\($n).logging"),
          extra($v.logging.options; ["max-size","max-file"]; "services.\($n).logging.options"),
          ($v.depends_on // {} | .[] | extra(.; ["condition","required"]; "services.\($n).depends_on.*")),
          ($v.networks // {} | .[] | extra(.; ["aliases"]; "services.\($n).networks.*")),
          ($v.ports // [] | .[] | extra(.; ["host_ip","mode","protocol","published","target"]; "services.\($n).ports[]"))
        end),
    (.networks // {} | to_entries[] | .key as $n
      | extra(.value; ["name","external","internal","ipam"]; "networks.\($n)"),
        extra(.value.ipam; ["config"]; "networks.\($n).ipam"),
        (.value.ipam.config // [] | .[] | extra(.; ["subnet","gateway"]; "networks.\($n).ipam.config[]"))),
    (.volumes // {} | to_entries[] | extra(.value; ["name"]; "volumes.\(.key)")),
    (.secrets // {} | to_entries[] | extra(.value; ["name","file"]; "secrets.\(.key)"))
  ' <<<"$J")" || fail "the rendered file could not be read as compose keys" || return 1
  [[ -z "$bad" ]] || fail "not on the allow-list of compose keys (check_keys in scripts/check-prod-compose.sh): $(tr '\n' ' ' <<<"$bad")" \
    || return 1
  # Each service's variables, by name (#610). The render drops env_file but copies the file's lines into
  # `environment`, however the key was spelled (`"env_file"`, `? env_file`, a flow mapping), so the
  # text rule (check_prod_file_text) is only a fast lint and this is the check: a variable the files do
  # not set is refused. Its name is never printed: an env_file of a secret file can give a variable whose
  # name or value is the secret (up to Compose v5.7.0 a line without `=` becomes the name "" with the line
  # as its value; v5.8.0 and later drop it, and the check after this one refuses the key itself).
  bad="$(jq -r '
    (.services.worker.environment // {} | has("CLASSBEAT_SPOTDOWN_URL")) as $sd
    | (if .secrets // {} | has("oidc_signing_keys") then ["CLASSBEAT_OIDC_PLAYER_CLIENT_ID"] else [] end) as $player   # check_player
    | def app: ["CLASSBEAT_ADMIN_EMAILS","CLASSBEAT_CONNECTION_KEK_ID","CLASSBEAT_DATABASE_URL",
      "CLASSBEAT_DEEPSEEK_ENABLED","CLASSBEAT_ENVIRONMENT","CLASSBEAT_LOG_LEVEL","CLASSBEAT_MAIL_SUPPORT_ADDRESS","CLASSBEAT_PUBLIC_BASE_URL",
      "CLASSBEAT_SIGNUP_MODE","CLASSBEAT_SMTP_HOST","CLASSBEAT_SMTP_PORT","CLASSBEAT_SMTP_SENDER",
      "CLASSBEAT_SMTP_TLS","CLASSBEAT_SMTP_USERNAME"];
    def flags: ["CLASSBEAT_SWEDEBEAT_ENABLED",
      "CLASSBEAT_SWEDEBEAT_GATEWAY_URL","CLASSBEAT_SWEDEBEAT_STUDIO","CLASSBEAT_SONG_PICKING",
      "CLASSBEAT_COMPOSER_FLOW","CLASSBEAT_MOWL_LISTING_LAG_SECONDS","CLASSBEAT_SPOTIFY_LISTING_LAG_SECONDS"];
    def allowed_env: {
      "db": ["POSTGRES_DB","POSTGRES_PASSWORD_FILE"],
      "db-functions": [],
      "migrate": (app + ["CLASSBEAT_MIGRATIONS_DATABASE_URL"]),
      "worker": (app + flags + ["CLASSBEAT_MODEL_PROVIDER","CLASSBEAT_WORKER_CONCURRENCY"] + (if $sd then ["CLASSBEAT_SPOTDOWN_URL"] else [] end)
        + ($player | if . == [] then . else . + ["CLASSBEAT_PLAYER_BASE_URL"] end)),
      "web": (app + flags + ["CLASSBEAT_MAINT_DATABASE_URL","CLASSBEAT_OAUTH_GITHUB_CLIENT_ID",
        "CLASSBEAT_OAUTH_GOOGLE_CLIENT_ID","CLASSBEAT_OAUTH_MICROSOFT_CLIENT_ID","CLASSBEAT_OAUTH_VISIBLE_PROVIDERS",
        "CLASSBEAT_LOCALES","CLASSBEAT_MOWL_QR_ENABLED","CLASSBEAT_SKETCH_WITHOUT_MOWL","CLASSBEAT_SMTP_CA_FILE","CLASSBEAT_TRUSTED_PROXIES",
        "CLASSBEAT_TURNSTILE_ENABLED","CLASSBEAT_TURNSTILE_SITE_KEY","CLASSBEAT_PASSKEYS","CLASSBEAT_WEBAUTHN_RP_ID"]
        + ($player | if . == [] then . else . + ["CLASSBEAT_OIDC_PLAYER_REDIRECT_URI"] end))
    };
    .services | to_entries[] | .key as $n | (.value.environment // {}) as $e
    | if ($e | type) != "object" then "services.\($n).environment (not a mapping)"
      else (($e | keys) - (allowed_env[$n] // [])) as $x
        | ((allowed_env[$n] // []) - ($e | keys)) as $m
        | (if ($x | length) > 0 then "services.\($n).environment: \($x | length) variable(s) the production files do not set (names not printed)" else empty end),
          (if ($m | length) > 0 then "services.\($n).environment lacks \($m | join(" "))" else empty end)
      end' <<<"$J")" || fail "the rendered environment could not be read" || return 1
  [[ -z "$bad" ]] || fail "variables not on the allow-list (an env_file's lines are copied into environment: remove env_file, set the documented variables in .env, keep secrets as files under secrets/; check_keys): $(tr '\n' ' ' <<<"$bad")" \
    || return 1
  # env_file itself (compose_json, #1611), for one that added no variable above.
  bad="$(jq -r '."x-env-files" | if type == "array" then .[] else error("no list") end' <<<"$J")" \
    || fail "the rendered env_file list could not be read" || return 1
  [[ -z "$bad" ]] || fail "no env_file, whatever its file holds: remove it, set the documented variables in .env, keep secrets as files under secrets/ (check_keys): $(tr '\n' ' ' <<<"$bad")" \
    || return 1
  # Top-level networks by key (#598 review, finding 5): only the ones the shipped files use. proxy is
  # the owner's external network; every other one is the project's own (not external, its default
  # name `<project>_<key>`), so a `name:` cannot join web or the worker to some other existing network.
  bad="$(jq -r '.name as $p | .networks // {} | to_entries[]
      | if (.key | IN("backend","egress","proxy","web-out","spotdown")) | not then "networks.\(.key)"
        elif .key == "spotdown" then empty   # the external one: check_spotdown
        elif .key != "proxy" and ((.value.external // false) or .value.name != ($p + "_" + .key))
        then "networks.\(.key) (external or renamed)" else empty end' <<<"$J")" \
    || fail "the rendered networks could not be read" || return 1
  [[ -z "$bad" ]] || fail "networks: only backend, egress and web-out (the project's own) and the external proxy and spotdown: $(tr '\n' ' ' <<<"$bad")" \
    || return 1
  # A DNS alias on a shared network could take a name another container resolves (`db`, a model
  # provider): none anywhere but web's classbeat-web on the owner's proxy network (#1481 review).
  q '[.services | to_entries[] | .key as $n | .value.networks // {} | to_entries[]
      | select((.value // {}).aliases // [] | length > 0) | select(($n == "web" and .key == "proxy") | not)] | length == 0' \
    || fail "no network alias but web's on the proxy network (an alias could take a name another service resolves)" || return 1
  # The values of the allowed keys that reach the host or another container.
  q '[.services[] | .logging.driver] | all(. == "json-file")' || fail "every service logs with json-file" || return 1
  q '[.services[] | select(has("security_opt")) | .security_opt] | all(. == ["no-new-privileges:true"])' \
    || fail "security_opt is exactly [\"no-new-privileges:true\"] (no seccomp, apparmor, systempaths or label option)" || return 1
  q '[.services[] | select(has("cap_drop")) | .cap_drop] | all(. == ["ALL"])' \
    || fail "cap_drop is exactly [\"ALL\"]" || return 1
  q --arg g "$secrets_gid" '[.services[] | select(has("group_add")) | .group_add | map(tostring)] | all(. == [$g])' \
    || fail "group_add is exactly [\"$secrets_gid\"] (no other group, root's included)" || return 1
  # ADR 0026 stage 1 (#735): web and the worker keep a CPU and a memory ceiling (a positive number
  # of CPUs; mem_limit as the render gives it, in bytes), so a mix analysis cannot starve the box.
  q '[.services.web, .services.worker | (.cpus | tonumber? // 0) > 0 and ((.mem_limit // "") | tostring | test("^[1-9][0-9]*$"))] | all' \
    || fail "web and worker keep a cpus and a mem_limit ceiling (compose.prod.yaml, runbook section 5c)" || return 1
  # The command, entrypoint and tmpfs mounts are the ones the files have: a changed one is a reviewed
  # change to this list (an entrypoint or a tmpfs option can reach what the keys above cannot).
  q 'def known: {
       "db": {}, "web": {"tmpfs": ["/tmp"]}, "worker": {"command": ["python","-m","classbeat.worker"]},
       "migrate": {"command": ["alembic","upgrade","head"]},
       "db-functions": {"entrypoint": ["sh","/queue/db-functions.sh"], "tmpfs": ["/run/pgpass:mode=0700,uid=999,gid=999"]}
     };
     [.services | to_entries[] | .key as $n | .value as $v | known[$n] as $k
       | ["command","entrypoint","tmpfs"][] | select(($v[.] // null) != ($k[.] // null))] | length == 0' \
    || fail "command, entrypoint and tmpfs are the ones in the production files" || return 1
}

