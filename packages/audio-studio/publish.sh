#!/bin/bash
# Publishes the version already in package.json, from a commit on origin/main, then
# tags that commit. The version bump and CHANGELOG land first in a reviewed PR; see
# RELEASING.md. This script never edits, commits or pushes anything but the tag.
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

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

version=$(node -p "require('./package.json').version")
tag="@siteed/audio-studio@${version}"
dist_tag=latest
if [[ $version == *-* ]]; then
    dist_tag=beta
fi

git fetch -q origin main --tags
[[ -z $(git status --porcelain) ]] || die "Uncommitted changes. Release from a clean checkout of origin/main."
head=$(git rev-parse HEAD)
git merge-base --is-ancestor "$head" origin/main || die "HEAD $head is not on origin/main. Merge the release PR first."
if git rev-parse -q --verify "refs/tags/${tag}" >/dev/null; then
    die "Tag ${tag} already exists."
fi
if npm view "@siteed/audio-studio@${version}" version >/dev/null 2>&1; then
    die "@siteed/audio-studio@${version} is already on npm."
fi

echo -e "${BLUE}Releasing ${tag} from ${head} with dist-tag '${dist_tag}'${NC}"
read -r -p "$(echo -e "${YELLOW}Continue? [y/N]: ${NC}")" confirm
[[ $confirm =~ ^[Yy]$ ]] || exit 1

yarn lint
yarn clean
yarn build
yarn build:plugin

npm publish --tag "$dist_tag"

git tag "$tag" "$head"
git push origin "refs/tags/${tag}"
echo -e "${GREEN}Published and tagged ${tag}${NC}"

# jsDelivr syncs from npm within about 5 minutes
echo -e "${BLUE}Verify the WASM CDN URL once it propagates:${NC}"
echo "  https://cdn.jsdelivr.net/npm/@siteed/audio-studio@${version}/prebuilt/wasm/mel-spectrogram.js"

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
