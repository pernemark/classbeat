#!/usr/bin/env bash
# CI (e2e job, shard 1): the classbeat-db image (built as classbeat-db-check by an earlier step) has
# no gosu, and a fresh database initialises as postgres with every init file (#1600, #1611).
# Needs Docker and RUNNER_TEMP. Moved out of ci.yml (split on touch).
set -euo pipefail
docker run --rm --entrypoint sh classbeat-db-check -c 'test ! -e /usr/local/bin/gosu && ! command -v gosu'
d="$RUNNER_TEMP/dbinit"; mkdir -p "$d"
for f in pg owner app; do printf 'ci-dummy-%s' "$f" > "$d/$f"; done
chmod 755 "$d"; chmod 644 "$d"/*
cid="$(docker run -d --user postgres -e POSTGRES_DB=classbeat \
  -e POSTGRES_PASSWORD_FILE=/s/pg -e DATABASE_OWNER_PASSWORD_FILE=/s/owner \
  -e DATABASE_PASSWORD_FILE=/s/app -v "$d:/s:ro" classbeat-db-check)"
trap 'docker rm -f "$cid" >/dev/null' EXIT
# Ready over TCP, not only the roles (#1611): while the init files run, the entrypoint's
# server listens on the socket alone. A failing init file stops the container instead.
ok=0
for _ in $(seq 1 60); do
  if docker exec "$cid" pg_isready -q -h 127.0.0.1 -U postgres; then ok=1; break; fi
  [ "$(docker inspect --format '{{.State.Running}}' "$cid")" = true ] || break
  sleep 2
done
[ "$ok" = 1 ] && [ "$(docker exec "$cid" psql -U postgres -d classbeat -tAc \
  "select count(*) from pg_roles where rolname in ('classbeat_owner','classbeat_app')")" = 2 ] \
  || { docker logs "$cid" 2>&1 | tail -30; echo "::error::the database image did not initialise as postgres"; exit 1; }
