#!/usr/bin/env bash
# CI (e2e job): every image that starting the stack and building its images downloads, one per line,
# for scripts/ci-pull.sh (#1646). From `docker compose config` (the job's COMPOSE_FILE and
# COMPOSE_PROFILES; services this repository builds are left out) and from each Dockerfile's
# `# syntax=` line, FROM lines, `COPY --from=` and `RUN --mount=from=` (stage names and numbers left
# out). Run from the repository root.
#   ci-stack-images.sh [Dockerfile...]
set -euo pipefail
[ "$#" -ge 1 ] || set -- Dockerfile docker/postgres/Dockerfile

compose="$(docker compose config --format json \
  | jq -r '[.services[] | select(.build) | .image] as $built
      | [.services[] | select(.build == null and .pull_policy != "never") | .image] - $built
      | .[]')"
bases="$(awk '
  function external(name) { if (name != "" && name !~ /^[0-9]+$/ && name != "scratch") used[name] = 1 }
  function instruction(text,    word, n, i, k, part, parts) {
    n = split(text, word, " ")
    if (toupper(word[1]) == "FROM") {
      for (i = 2; word[i] ~ /^--/; i++) {}
      if (!(word[i] in stage)) external(word[i])
      if (toupper(word[i + 1]) == "AS") stage[word[i + 2]] = 1
    } else if (toupper(word[1]) ~ /^(COPY|ADD|RUN)$/) {
      # Only the instruction'"'"'s own flags, which come before its first argument.
      for (i = 2; i <= n && word[i] ~ /^--/; i++) {
        if (word[i] ~ /^--from=/) later[substr(word[i], 8)] = 1
        if (word[i] !~ /^--mount=/) continue
        parts = split(substr(word[i], 9), part, ",")
        for (k = 1; k <= parts; k++) if (part[k] ~ /^from=/) later[substr(part[k], 6)] = 1
      }
    }
  }
  function finish(    name) {
    instruction(line); line = ""
    for (name in later) if (!(name in stage)) external(name)
    for (name in used) print name
    split("", used); split("", later); split("", stage)
  }
  FNR == 1 && NR > 1 { finish() }
  /^# *syntax *=/ { sub(/^# *syntax *= */, ""); print $1; next }
  /^[[:space:]]*#/ { next }
  /\\[[:space:]]*$/ { sub(/\\[[:space:]]*$/, ""); line = line " " $0; next }
  { instruction(line " " $0); line = "" }
  END { finish() }' "$@")"
printf '%s\n%s\n' "$compose" "$bases" | sed '/^$/d' | sort -u
