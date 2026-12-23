#!/usr/bin/env bash
# A release must never be skipped without a failure, or publish anywhere but under this
# repository's owner (docs/runbooks/vps-deploy.md section 11). Checks that:
#   - release.yml has no job or step `if:` or `continue-on-error:` and no `defaults:`, the owner check
#     is a plain `name`/`env`/`run` step, its image names follow `github.repository`, and the
#     first step of `verify` passes only in the canonical repository; every other job needs it;
#   - the canonical name is the repository this CI run is in (a move or rename fails here, on a
#     pull request, not at the next tag);
#   - the compose files, check scripts and runbook name images and release URLs of that owner; only
#     the runbook may skip text, in one marked section.
# Then it shows that the check fails on each kind of change. Run by scripts/test-ci-runners.sh.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"

# The one place to change when the repository moves (release.yml's first step must match).
canonical=pernemark/classbeat
owner="${canonical%/*}"

command -v yq > /dev/null || { echo "FAIL yq is missing"; exit 1; }

# check <root> <repository this run is in, or empty>
check() {
  local r="$1" running="$2" w bad=0 job n step repo f hits keys marks
  w="$r/.github/workflows/release.yml"
  fail() { echo "FAIL $*"; bad=1; }

  [ -z "$running" ] || [ "$running" = "$canonical" ] \
    || fail "this repository is '$running' but releases run only in '$canonical': the next release would fail"

  # shellcheck disable=SC2016  # literal GitHub expressions, not shell
  [ "$(yq -r '.env.IMAGE' "$w")" = 'ghcr.io/${{ github.repository }}' ] || fail "IMAGE does not follow github.repository"
  # shellcheck disable=SC2016
  [ "$(yq -r '.env.DB_IMAGE' "$w")" = 'ghcr.io/${{ github.repository }}-db' ] || fail "DB_IMAGE does not follow github.repository"
  # Parsed, not grepped, so quoted and flow-style keys count too.
  keys="$(yq -r '.jobs[] | (., .steps[]) | keys | .[]' "$w")" || { fail "cannot read release.yml's jobs and steps"; keys=""; }
  if grep -qx 'if' <<< "$keys"; then fail "release.yml has an 'if:': a skipped release does not fail"; fi
  if grep -qx 'continue-on-error' <<< "$keys"; then fail "release.yml has a 'continue-on-error:': a failed check would not stop it"; fi
  # A `shell:` of its own, here or as a default, could run the step's script without failing.
  keys="$(yq -r '(., .jobs[]) | keys | .[]' "$w")" || { fail "cannot read release.yml's keys"; keys=""; }
  if grep -qx 'defaults' <<< "$keys"; then fail "release.yml sets 'defaults:'"; fi
  keys="$(yq -r '.jobs.verify.steps[0] | keys | .[]' "$w" | sort | tr '\n' ' ')"
  [ "$keys" = "env name run " ] || fail "the first step of verify has other keys than name, env and run: $keys"

  # shellcheck disable=SC2016
  [ "$(yq -r '.jobs.verify.steps[0].env.REPOSITORY' "$w")" = '${{ github.repository }}' ] \
    || fail "the first step of verify does not read github.repository"
  step="$(yq -r '.jobs.verify.steps[0].run' "$w")"
  REPOSITORY="$canonical" bash -c "$step" > /dev/null 2>&1 || fail "the first step of verify refuses $canonical"
  for repo in magpern/classbeat "someone/classbeat" "$canonical-fork" ""; do
    if REPOSITORY="$repo" bash -c "$step" > /dev/null 2>&1; then
      fail "the first step of verify lets '$repo' release"
    fi
  done
  while IFS= read -r job; do
    [ "$job" = verify ] && continue
    n="$(yq -r ".jobs[\"$job\"].needs" "$w")"
    [ "$n" != null ] && [ -n "$n" ] || fail "job '$job' needs no other job, so it runs when verify fails"
  done < <(yq -r '.jobs | keys | .[]' "$w")

  # Image names, attestation flags and release URLs. Skipped: the runbook's marked part about the
  # former owner, and the rollback check's fallback to the images published under it.
  for f in "$r"/compose.prod*.yaml "$r"/scripts/check-prod-compose*.sh "$r"/scripts/check-prod-compose*.bash \
    "$r"/docs/runbooks/vps-deploy.md; do
    [ -f "$f" ] || { fail "${f#"$r"/} is missing"; continue; }
    # The markers hide text from this check: one start, then one end, holding at most its own heading.
    marks="$(awk '/<!-- former-owner:start -->/ { printf "s"; inside = 1; next }
      /<!-- former-owner:end -->/ { printf "e"; inside = 0; next }
      inside && /^##+ / { printf "h" }' "$f")"
    case "${f##*/}:$marks" in
      vps-deploy.md:se | vps-deploy.md:she) ;;
      vps-deploy.md:*) fail "${f#"$r"/}: the former-owner markers are missing, unbalanced, out of order or too wide ($marks)" ;;
      *:) ;;
      *) fail "${f#"$r"/}: only the runbook may mark text as naming the former owner" ;;
    esac
    hits="$(sed '/<!-- former-owner:start -->/,/<!-- former-owner:end -->/d' "$f" \
      | grep -Eo '(ghcr\.io/|github\.com/|-R |--repo |--signer-workflow )[A-Za-z0-9_.-]+/classbeat(-db)?([^A-Za-z0-9_-]|$)' \
      | grep -Ev "[/ ]$owner/classbeat" || true)"
    if [ "${f##*/}" = check-prod-compose-rollback.bash ]; then
      hits="$(grep -v '^ghcr\.io/magpern/' <<< "$hits" || true)"
    fi
    [ -z "$hits" ] || fail "${f#"$r"/} names another owner: $(tr '\n' ' ' <<< "$hits")"
  done
  grep -q -- "--entrypoint ls \"ghcr\.io/$canonical:\$old\"" "$r/scripts/check-prod-compose-rollback.bash" \
    || fail "the rollback check does not look for ghcr.io/$canonical"
  grep -q "ghcr\.io/$canonical:" "$r/compose.prod.yaml" || fail "compose.prod.yaml does not run ghcr.io/$canonical"
  grep -q "ghcr\.io/$canonical-db:" "$r/compose.prod.yaml" || fail "compose.prod.yaml does not run ghcr.io/$canonical-db"
  return "$bad"
}

# A fork's own runs are not checked against the name: it releases nothing anyway.
running="${GITHUB_REPOSITORY:-}"
if [ -n "${GITHUB_EVENT_PATH:-}" ] && [ "$(yq -r '.repository.fork' "$GITHUB_EVENT_PATH")" = true ]; then
  running=""
fi
check "$root" "$running"
echo "ok releases run in $canonical and every image name agrees"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

copy() {
  rm -rf "$tmp/r"
  mkdir -p "$tmp/r/.github" "$tmp/r/scripts" "$tmp/r/docs/runbooks"
  cp -r "$root/.github/workflows" "$tmp/r/.github/"
  cp "$root"/compose.prod*.yaml "$tmp/r/"
  cp "$root"/scripts/check-prod-compose* "$tmp/r/scripts/"
  cp "$root/docs/runbooks/vps-deploy.md" "$tmp/r/docs/runbooks/"
}
# refused <case> <file> <sed script>: the edited copy must fail the check.
refused() {
  copy
  sed -i "$3" "$tmp/r/$2"
  ! cmp -s "$root/$2" "$tmp/r/$2" || { echo "FAIL self-test '$1' changed nothing"; exit 1; }
  if check "$tmp/r" "$canonical" > /dev/null; then
    echo "FAIL self-test: $1 was accepted"
    exit 1
  fi
  echo "ok self-test: $1 is refused"
}
w=.github/workflows/release.yml
copy
check "$tmp/r" "$canonical" > /dev/null || { echo "FAIL self-test: the unchanged copy is refused"; exit 1; }
if check "$tmp/r" elsewhere/classbeat > /dev/null; then echo "FAIL self-test: a moved repository was accepted"; exit 1; fi
echo "ok self-test: a moved repository is refused"
refused "a job condition on the old name" "$w" "s/^    name: Verify tag\$/&\\n    if: github.repository == 'magpern\\/classbeat'/"
refused "a first step for another repository" "$w" "s|!= 'pernemark/classbeat'|!= 'magpern/classbeat'|"
refused "a first step that passes everywhere" "$w" 's/^            exit 1$/            exit 0/'
refused "a step that may fail" "$w" 's/^      - name: This is the repository that releases$/&\n        continue-on-error: true/'
refused "a job that may fail" "$w" 's/^    name: Verify tag$/&\n    continue-on-error: true/'
refused "a condition on the owner check" "$w" 's/^      - name: This is the repository that releases$/&\n        "if": false/'
refused "a shell of its own on the owner check" "$w" 's/^      - name: This is the repository that releases$/&\n        shell: bash -c true {0}/'
refused "a default shell" "$w" 's/^permissions: {}$/defaults: {run: {shell: "bash -c true {0}"}}\n&/'
rb=docs/runbooks/vps-deploy.md
refused "a missing end marker" "$rb" '/<!-- former-owner:end -->/d'
refused "a missing start marker" "$rb" '/<!-- former-owner:start -->/d'
refused "markers out of order" "$rb" 's/former-owner:start/former-owner:tmp/; s/former-owner:end/former-owner:start/; s/former-owner:tmp/former-owner:end/'
# shellcheck disable=SC2016  # a sed address, not a shell variable
refused "a second marked part" "$rb" '$a<!-- former-owner:start -->\n<!-- former-owner:end -->'
# shellcheck disable=SC2016  # a sed address, not a shell variable
refused "a marked part over further sections" "$rb" '/<!-- former-owner:end -->/d; $a<!-- former-owner:end -->'
refused "a marker outside the runbook" compose.prod.yaml '1i# <!-- former-owner:start -->'
refused "a rollback check without the new name" scripts/check-prod-compose-rollback.bash 's|ghcr\.io/pernemark/|ghcr.io/magpern/|g'
refused "a rollback that only mentions the new name" scripts/check-prod-compose-rollback.bash 's|--entrypoint ls "ghcr\.io/pernemark/|--entrypoint ls "ghcr.io/magpern/|'
refused "a job that does not need verify" "$w" '0,/^    needs: verify$/{/^    needs: verify$/d}'
refused "a fixed image name" "$w" 's|^  IMAGE: .*|  IMAGE: ghcr.io/magpern/classbeat|'
refused "an old image in compose" compose.prod.yaml 's|ghcr\.io/pernemark/classbeat-db:|ghcr.io/magpern/classbeat-db:|'
refused "an old attestation flag in the runbook" docs/runbooks/vps-deploy.md '0,/-R pernemark\/classbeat /s//-R magpern\/classbeat /'
refused "an old image in the install check" scripts/check-prod-compose-secrets.bash 's|ghcr\.io/pernemark/|ghcr.io/magpern/|'
echo "all tests passed"
