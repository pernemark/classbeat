#!/usr/bin/env bash
# Tests scripts/ci-pull.sh, ci-postgres.sh and ci-stack-images.sh against a stub `docker` (no
# network, no daemon): a refused pull is tried again with a growing wait, a pull that never succeeds
# fails by name, and nothing but the pull is ever repeated. Needs jq and yq. Run by the `checks` job.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export STUB="$work/stub"

failures=0
report() { echo "$1 $2"; [ "$1" = ok ] || failures=$((failures + 1)); }
check() { local name="$1"; shift; if "$@"; then report ok "$name"; else report FAIL "$name"; sed 's/^/    /' "$work/out" "$STUB/calls"; fi; }

# The stubs log every call. `docker pull` refuses the first $STUB/refuse calls.
mkdir -p "$work/bin"
cat > "$work/bin/docker" <<'STUBEOF'
#!/usr/bin/env bash
echo "docker $*" >> "$STUB/calls"
case "$1 $2" in
  "image inspect") grep -qxF -- "$3" "$STUB/present" ;;
  "pull --quiet")
    n="$(grep -c '^docker pull ' "$STUB/calls")"
    [ "$n" -gt "$(cat "$STUB/refuse")" ] || { echo "denied: requested access to the resource is denied" >&2; exit 1; } ;;
  "compose config") cat "$STUB/compose.json" ;;
  "run --detach") exit "$(cat "$STUB/run-exit")" ;;
  "inspect --format") cat "$STUB/state" ;;
  *) : ;;
esac
STUBEOF
# shellcheck disable=SC2016  # written into the stub as is
printf '#!/usr/bin/env bash\necho "sleep $*" >> "$STUB/calls"\n' > "$work/bin/sleep"
chmod +x "$work/bin/docker" "$work/bin/sleep"
PATH="$work/bin:$PATH"

reset() { # reset <refused pulls>
  rm -rf "$STUB"; mkdir -p "$STUB"
  echo "$1" > "$STUB/refuse"; echo 0 > "$STUB/run-exit"; echo "running healthy" > "$STUB/state"
  : > "$STUB/calls"; : > "$STUB/present"
}
run() { got=0; "$@" > "$work/out" 2>&1 || got=$?; }
count() { grep -c -- "^$1" "$STUB/calls" || true; }
waits() { sed -n 's/^sleep //p' "$STUB/calls" | tr '\n' ' '; }

reset 0
run "$here/ci-pull.sh" a:1 b:2
check "both images pulled once, no wait" test "$got/$(count 'docker pull')/$(count sleep)" = 0/2/0

reset 2
run "$here/ci-pull.sh" a:1
check "refused twice, then pulled" test "$got/$(count 'docker pull')/$(waits)" = "0/3/15 30 "

reset 1000 # must fail
run "$here/ci-pull.sh" a:1 b:2
check "never pulled: fails after 5 attempts" test "$got/$(count 'docker pull')/$(waits)" = "1/5/15 30 45 60 "
check "the log names the refused image" grep -qF 'download refused: a:1' "$work/out"

reset 1000
echo a:1 > "$STUB/present"
run "$here/ci-pull.sh" a:1
check "an image already here is not pulled" test "$got/$(count 'docker pull')" = 0/0

cd "$root"
db="$(yq -r '.services.db.image' compose.yaml)"
reset 2
run "$here/ci-postgres.sh" start
check "postgres: pull retried, container started once" test "$got/$(count 'docker pull')/$(count 'docker run')" = 0/3/1
check "postgres: compose's image, port and health check" grep -qE -- \
  "^docker run .*-p 5432:5432 --health-cmd pg_isready -U postgres --health-interval 5s --health-timeout 5s --health-retries 10 $db\$" "$STUB/calls"

reset 1000
run "$here/ci-postgres.sh" start
check "postgres: a refused image fails by name, nothing started" test "$got/$(count 'docker run')" = 1/0
check "postgres: the log names the image" grep -qF "download refused: $db" "$work/out"

reset 0; echo 125 > "$STUB/run-exit"
run "$here/ci-postgres.sh" start
check "postgres: a failed docker run is not run again" test "$got/$(count 'docker run')" = 125/1

reset 0; echo "running unhealthy" > "$STUB/state"
run "$here/ci-postgres.sh" start
check "postgres: unhealthy fails, container not restarted" test "$got/$(count 'docker run')" = 1/1

reset 0
JOB_STATUS=success run "$here/ci-postgres.sh" stop
check "postgres: stop removes the container" grep -qE '^docker rm --force --volumes ci-postgres-' "$STUB/calls"
check "postgres: no log after a successful job" test "$(count 'docker logs')" = 0

reset 0
JOB_STATUS=failure run "$here/ci-postgres.sh" stop
check "postgres: a failed job prints the log before the container goes" \
  test "$got/$(sed -n 's/^docker \([a-z]*\) .*/\1/p' "$STUB/calls" | tr '\n' ' ')" = "0/logs rm "

# The workflow's own step that pulls the swag config check's image.
reset 0
step="$(yq -r '.jobs.checks.steps[] | select(.name == "Pull the swag config check'"'"'s image") | .run' .github/workflows/ci.yml)"
# shellcheck disable=SC2016  # a sed program
nginx="$(sed -n 's/^nginx_image="${PROD_CHECK_NGINX_IMAGE:-\([^}]*\)}"$/\1/p' scripts/check-prod-compose-setup.bash)"
run bash -c "$step"
check "the checks job pulls the check script's nginx image" \
  test -n "$nginx" -a "$got/$(grep '^docker pull' "$STUB/calls")" = "0/docker pull --quiet $nginx"

reset 0
cat > "$STUB/compose.json" <<'JSON'
{"services": {"web": {"build": {}, "image": "app:local"}, "worker": {"image": "app:local"},
  "fake": {"image": "other:local", "pull_policy": "never"}, "db": {"image": "pg:1"}, "db2": {"image": "pg:1"}}}
JSON
cat > "$work/Dockerfile" <<'DOCKERFILE'
# syntax=front:1
FROM tool:1 AS tool
FROM --platform=linux/amd64 base:2 as build
COPY --from=copied:3 /a /a
COPY --chown=1 --from=tool /b /b
COPY --from=0 /c /c
RUN --mount=from=tool,source=/x,target=/x \
    --mount=type=bind,from=mounted:4,target=/y \
    echo --from=not-an-image
# COPY --from=commented:5 /d /d
FROM build
FROM tool
COPY --from=later /e /e
FROM scratch AS later
DOCKERFILE
run "$here/ci-stack-images.sh" "$work/Dockerfile"
check "stack images: compose's and the Dockerfile's, once each, no stage or local image" \
  test "$got/$(tr '\n' ' ' < "$work/out")" = "0/base:2 copied:3 front:1 mounted:4 pg:1 tool:1 "

# Against this repository's own Dockerfiles: every base is listed.
run "$here/ci-stack-images.sh"
for image in docker/dockerfile:1 "$db" $(awk 'toupper($1) == "FROM" { print $2 }' Dockerfile docker/postgres/Dockerfile); do
  check "stack images list $image" grep -qxF -- "$image" "$work/out"
done

[ "$failures" -eq 0 ] || { echo "$failures failure(s)"; exit 1; }
echo "all ok"
