#!/bin/bash
# Publishes the version already in package.json from a reviewed commit, then tags that
# commit. The version bump and CHANGELOG land first in a reviewed PR; see RELEASING.md.
# This script never edits, commits or pushes anything but the tag.
#
# Usage: publish.sh [--branch <name>] [--dist-tag <tag>] [--push-tag]
#   --branch    release from origin/<name> instead of origin/main (maintenance releases)
#   --dist-tag  npm dist-tag; required with --branch, else latest (beta for a prerelease)
#   --push-tag  recovery: the version is on npm but the tag push failed; push the local tag
set -euo pipefail

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

die() {
    echo -e "${RED}$1${NC}" >&2
    exit 1
}

branch=main
dist_tag=
push_tag_only=false
while [[ $# -gt 0 ]]; do
    case "$1" in
        --branch) branch="${2:?--branch needs a name}"; shift 2 ;;
        --dist-tag) dist_tag="${2:?--dist-tag needs a name}"; shift 2 ;;
        --push-tag) push_tag_only=true; shift ;;
        *) die "Unknown argument: $1" ;;
    esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

package=$(node -p "require('./package.json').name")
version=$(node -p "require('./package.json').version")
registry=$(node -p "require('./package.json').publishConfig.registry")
tag="${package}@${version}"

if [[ -z $dist_tag ]]; then
    # On a maintenance branch, latest may belong to a newer major; make the caller choose.
    [[ $branch == main ]] || die "--branch needs an explicit --dist-tag."
    dist_tag=latest
    if [[ $version == *-* ]]; then
        dist_tag=beta
    fi
fi

# Prints "published" or "missing"; any other registry failure stops the release.
npm_state() {
    local out err
    err=$(mktemp)
    if out=$(npm view "${package}@${version}" version --registry "$registry" --"${package%%/*}":registry="$registry" 2>"$err"); then
        rm -f "$err"
        [[ -n $out ]] && echo published || echo missing
    elif grep -q E404 "$err"; then
        rm -f "$err"
        echo missing
    else
        die "Could not query ${registry} for ${package}@${version}:\n$(cat "$err")"
    fi
}

git fetch -q origin "$branch" --tags
[[ -z $(git status --porcelain) ]] || die "Uncommitted changes. Release from a clean checkout of origin/${branch}."
head=$(git rev-parse HEAD)
git merge-base --is-ancestor "$head" "origin/${branch}" || die "HEAD $head is not on origin/${branch}. Merge the release PR first."
state=$(npm_state)

if $push_tag_only; then
    [[ $state == published ]] || die "${package}@${version} is not on npm; run without --push-tag."
    git ls-remote --exit-code --tags origin "refs/tags/${tag}" >/dev/null && die "Tag ${tag} is already on origin."
    local_target=$(git rev-parse -q --verify "refs/tags/${tag}^{commit}") ||
        die "No local tag ${tag}. Run --push-tag from the clone whose release published it."
    [[ $local_target == "$head" ]] || die "Local tag ${tag} points at ${local_target}, not HEAD ${head}."
    git push origin "refs/tags/${tag}"
    echo -e "${GREEN}Pushed ${tag}${NC}"
    exit 0
fi

if git rev-parse -q --verify "refs/tags/${tag}" >/dev/null; then
    die "Tag ${tag} already exists. If npm has the version and only the push failed, rerun with --push-tag."
fi
[[ $state == missing ]] || die "${package}@${version} is already on npm."

echo -e "${BLUE}Releasing ${tag} from ${head} (origin/${branch}) with dist-tag '${dist_tag}'${NC}"
read -r -p "$(echo -e "${YELLOW}Continue? [y/N]: ${NC}")" confirm
[[ $confirm =~ ^[Yy]$ ]] || exit 1

yarn lint
yarn clean
yarn build
yarn build:plugin

npm publish --tag "$dist_tag"

git tag "$tag" "$head"
git push origin "refs/tags/${tag}" ||
    die "Published, but pushing ${tag} failed. Rerun with --push-tag$( [[ $branch == main ]] || echo " --branch ${branch} --dist-tag ${dist_tag}") once origin is reachable."
echo -e "${GREEN}Published and tagged ${tag}${NC}"

# jsDelivr syncs from npm within about 5 minutes
echo -e "${BLUE}Verify the WASM CDN URL once it propagates:${NC}"
echo "  https://cdn.jsdelivr.net/npm/${package}@${version}/prebuilt/wasm/mel-spectrogram.js"

# Deploys run from main only: the docs site and apps track the current major.
[[ $branch == main ]] || exit 0

# The API reference is regenerated and committed in the release PR (yarn docgen);
# this only rebuilds and deploys the site from main.
read -r -p "$(echo -e "${YELLOW}Deploy the documentation site? [y/N]: ${NC}")" deploy_docs
if [[ $deploy_docs =~ ^[Yy]$ ]]; then
    cd "$SCRIPT_DIR/../../documentation_site"
    yarn build
    yarn deploy
    cd "$SCRIPT_DIR"
fi

read -r -p "$(echo -e "${YELLOW}Deploy the playground app? [y/N]: ${NC}")" deploy_playground
if [[ $deploy_playground =~ ^[Yy]$ ]]; then
    (cd "$SCRIPT_DIR/../../apps/playground" && yarn publish)
fi

read -r -p "$(echo -e "${YELLOW}Deploy the minimal app? [y/N]: ${NC}")" deploy_minimal
if [[ $deploy_minimal =~ ^[Yy]$ ]]; then
    (cd "$SCRIPT_DIR/../../apps/minimal" && yarn publish)
fi
