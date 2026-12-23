#!/usr/bin/env bash
# Every job of every workflow has exactly the runner switch below as its `runs-on`
# (docs/developer-commands.md, "Which runners the jobs use"). The repository is public: a job
# with its own `runs-on` could put a fork's pull request on a self-hosted runner, or ignore the
# CI_RUNNER variable. Then it shows that the check fails on a changed, a missing and a new job.
# Run by the `checks` job; it also runs scripts/test-release-owner.sh.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
workflows="$here/../.github/workflows"

# Self-hosted only for the listed events, and for a pull request only from this repository itself:
# a fork, a deleted fork (no head repository) and any event not listed get GitHub's runners.
# shellcheck disable=SC2016  # a literal GitHub expression, not shell
expected='${{ fromJSON(vars.CI_RUNNER == '\''self-hosted'\'' && (contains(fromJSON('\''["push","schedule","workflow_dispatch","merge_group"]'\''), github.event_name) || (github.event_name == '\''pull_request'\'' && github.event.pull_request.head.repo.full_name == github.repository)) && '\''["self-hosted","linux","x64"]'\'' || '\''["ubuntu-24.04"]'\'') }}'

command -v yq > /dev/null || { echo "FAIL yq is missing"; exit 1; }

# check_dir <dir>: 0 when the folder has workflows, each has jobs and every job matches.
check_dir() {
  local f job jobs got files=0 bad=0
  for f in "$1"/*.yml "$1"/*.yaml; do
    [ -e "$f" ] || continue
    files=$((files + 1))
    jobs="$(yq -r '.jobs | keys | .[]' "$f")" || { echo "FAIL ${f##*/}: cannot read its jobs"; return 1; }
    [ -n "$jobs" ] || { echo "FAIL ${f##*/}: no jobs"; bad=1; continue; }
    while IFS= read -r job; do
      got="$(yq -r ".jobs[\"$job\"][\"runs-on\"]" "$f")"
      if [ "$got" = "$expected" ]; then
        echo "ok ${f##*/}: $job"
      else
        echo "FAIL ${f##*/}: job '$job' does not use the runner switch of scripts/test-ci-runners.sh"
        bad=1
      fi
    done <<< "$jobs"
  done
  [ "$files" -gt 0 ] || { echo "FAIL no workflows in $1"; return 1; }
  return "$bad"
}

check_dir "$workflows"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# refused <case> <workflow> <sed script>: the edited copy of the workflows must fail the check.
refused() {
  rm -rf "$tmp/w"
  cp -r "$workflows" "$tmp/w"
  sed -i "$3" "$tmp/w/$2"
  ! cmp -s "$workflows/$2" "$tmp/w/$2" || { echo "FAIL self-test '$1' changed nothing"; exit 1; }
  if check_dir "$tmp/w" > /dev/null; then
    echo "FAIL self-test: $1 was accepted"
    exit 1
  fi
  echo "ok self-test: $1 is refused"
}
refused "a job fixed on the self-hosted runners" pr-title.yml \
  's/^    runs-on: .*/    runs-on: [self-hosted, linux, x64]/'
refused "a switch without the fork rule" release.yml \
  '0,/head\.repo\.full_name == github\.repository/s// head.repo.full_name != null/'
refused "a job with no runs-on" ci.yml '0,/^    runs-on: /{/^    runs-on: /d}'
# shellcheck disable=SC2016  # a sed address, not a shell variable
refused "a new job on another runner" pr-title.yml '$a\  extra:\n    runs-on: ubuntu-latest'

echo "all tests passed"

"$here/test-release-owner.sh"
