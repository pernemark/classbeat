#!/usr/bin/env bash
# CI (e2e job): every image that starting the stack and building its images downloads, one per line,
# for scripts/ci-pull.sh (#1646). From `docker compose config` (the job's COMPOSE_FILE and
# COMPOSE_PROFILES; services this repository builds are left out) and from each Dockerfile's
# `# syntax=` line and FROM lines (stage names left out). Run from the repository root.
#   ci-stack-images.sh [Dockerfile...]
set -euo pipefail
[ "$#" -ge 1 ] || set -- Dockerfile docker/postgres/Dockerfile

compose="$(docker compose config --format json \
  | jq -r '[.services[] | select(.build) | .image] as $built
      | [.services[] | select(.build == null and .pull_policy != "never") | .image] - $built
      | .[]')"
bases="$(awk '
  FNR == 1 { split("", stage) }
  /^# *syntax *=/ { sub(/^# *syntax *= */, ""); print $1; next }
  toupper($1) == "FROM" {
    i = 2
    while ($i ~ /^--/) i++
    if (!($i in stage) && $i != "scratch") print $i
    if (toupper($(i + 1)) == "AS") stage[$(i + 2)] = 1
  }' "$@")"
printf '%s\n%s\n' "$compose" "$bases" | sed '/^$/d' | sort -u
