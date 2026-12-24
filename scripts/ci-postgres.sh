#!/usr/bin/env bash
# CI (backend and backend-tests jobs): the job's throwaway Postgres, on 127.0.0.1:5432.
#   ci-postgres.sh start | stop
# A step, not a service container: GitHub pulls a service's image before any step and gives up after
# three quick tries (#1646). The image is compose.yaml's `db` image (the queue functions' md5 depends
# on it), pulled by scripts/ci-pull.sh; the container is started once. `stop` matters on a
# self-hosted runner, which outlives the job; unless JOB_STATUS is `success` or unset, it prints the
# database's log first. Run from the repository root.
set -euo pipefail
# One per runner, so a container left by a killed job is replaced and another runner's is not touched.
runner="${RUNNER_NAME:-local}"
name="ci-postgres-${runner//[^A-Za-z0-9_.-]/-}"

case "${1:-}" in
  stop)
    if [ "${JOB_STATUS:-success}" != success ]; then
      docker logs "$name" 2>&1 | tail -100 || true
    fi
    docker rm --force --volumes "$name" > /dev/null
    exit 0
    ;;
  start) ;;
  *) echo "usage: $0 start|stop" >&2; exit 2 ;;
esac

image="$(yq -r '.services.db.image' compose.yaml)"
"$(dirname "$0")/ci-pull.sh" "$image"
docker rm --force --volumes "$name" > /dev/null 2>&1 || true
# The password is for this job's database only; not a secret.
docker run --detach --name "$name" -e POSTGRES_PASSWORD=test -p 5432:5432 \
  --health-cmd "pg_isready -U postgres" --health-interval 5s --health-timeout 5s \
  --health-retries 10 "$image" > /dev/null
for _ in $(seq 1 60); do
  state="$(docker inspect --format '{{.State.Status}} {{.State.Health.Status}}' "$name")"
  case "$state" in
    "running healthy") echo "postgres is ready"; exit 0 ;;
    "running starting") sleep "${CI_POSTGRES_WAIT:-2}" ;;
    *) break ;;
  esac
done
docker logs "$name" 2>&1 | tail -30
echo "::error::postgres did not become healthy ($state)"
exit 1
