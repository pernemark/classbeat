#!/usr/bin/env bash
# CI: pull images before the step that uses them, and try a refused pull again (#1646).
#   ci-pull.sh <image>...
# Only the pull is repeated, never a command that runs in the image. Up to 5 attempts per image with
# a growing wait (15, 30, 45, 60 seconds), each cut off after 3 minutes; an image that still fails
# stops the script with "download refused" and its name. An image the machine already has is not
# pulled, as `docker run` and compose would not (self-hosted runners keep theirs).
# CI_PULL_WAIT (seconds, default 15) scales the wait, for scripts/test-ci-pull.sh.
set -euo pipefail
[ "$#" -ge 1 ] || { echo "usage: $0 <image>..." >&2; exit 2; }
attempts=5
for image in "$@"; do
  if docker image inspect "$image" > /dev/null 2>&1; then
    echo "$image: already here"
    continue
  fi
  for ((attempt = 1; attempt <= attempts; attempt++)); do
    echo "$image: pulling (attempt $attempt of $attempts)"
    timeout 180 docker pull --quiet "$image" && break
    if [ "$attempt" -eq "$attempts" ]; then
      echo "::error::download refused: $image ($attempts attempts)"
      exit 1
    fi
    sleep $((attempt * ${CI_PULL_WAIT:-15}))
  done
done
