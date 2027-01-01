#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════
# Bashgino Android — cut a release. One command: tag main, push the tag.
#
#   ./scripts/release.sh v1.1.0 ["release note"]
#
# The tag is the release switch — .github/workflows/android-release.yml builds
# the signed APK + AAB and publishes the GitHub release (the stable
# `bashgino-android.apk` alias is what https://bashgino.ir/download/android
# serves, so the website button points at this build as soon as it is up).
#
# The update gate reads the minimum supported version the backend publishes at
# /api/v1/app/config/ — bump it there (or in the Django admin) when this build
# becomes the floor.
# ═══════════════════════════════════════════════════════════════════════════
set -Eeuo pipefail

REMOTE="${REMOTE:-origin}"
VERSION="${1:-}"
MESSAGE="${2:-Bashgino Android ${VERSION#v}}"

usage() { echo "usage: $0 v<major>.<minor>.<patch> [message]" >&2; exit 2; }

[[ -n "$VERSION" ]] || usage
[[ "$VERSION" =~ ^v[0-9]+\.[0-9]+\.[0-9]+([-+][0-9A-Za-z.-]+)?$ ]] \
    || { echo "ERROR: '$VERSION' is not a semantic version tag (expected v1.2.3)" >&2; usage; }

cd "$(git rev-parse --show-toplevel)"

branch="$(git rev-parse --abbrev-ref HEAD)"
[[ "$branch" == "main" ]] \
    || { echo "ERROR: releases are cut from main (you are on '$branch') — merge develop into main first" >&2; exit 1; }
[[ -z "$(git status --porcelain)" ]] \
    || { echo "ERROR: working tree is dirty — commit or stash first" >&2; exit 1; }

git fetch --tags --quiet "$REMOTE" main
[[ "$(git rev-parse HEAD)" == "$(git rev-parse "$REMOTE/main")" ]] \
    || { echo "ERROR: local main is not $REMOTE/main — push or pull first" >&2; exit 1; }

if git rev-parse -q --verify "refs/tags/$VERSION" >/dev/null; then
    echo "ERROR: tag $VERSION already exists — tags are immutable, cut a new version" >&2
    exit 1
fi

git tag -a "$VERSION" -m "$MESSAGE"
git push "$REMOTE" "$VERSION"

slug="$(git remote get-url "$REMOTE" | sed -E 's#.+github\.com[:/]##; s#\.git$##')"
echo "tag $VERSION pushed — the Android release workflow is building APK + AAB:"
echo "  https://github.com/${slug}/actions/workflows/android-release.yml"
echo "  download:     https://bashgino.ir/download/android"
