# Releasing

## @siteed/audio-studio

Releases are cut by hand, not with the publisher tool, which tags before it commits and
pushes before it publishes.

1. Open a PR that sets the version in `packages/audio-studio/package.json`, moves
   `[Unreleased]` in its `CHANGELOG.md` under the new version, and commits the API
   reference from `yarn docgen`. It gets the usual external review and on-device
   validation.
2. After it merges, run `yarn release` from `packages/audio-studio/` on a clean
   checkout of `origin/main`. `publish.sh` refuses a dirty tree, a commit that is not on
   main, an existing tag, a version already on npm, or a registry it cannot reach. It
   builds and packs once, tags the commit `@siteed/audio-studio@<version>` locally
   with the tarball's integrity, publishes that tarball with `--tag latest` (`beta`
   for a prerelease version), and pushes only the tag. If npm has the version but the
   tag never reached origin, because the push failed or npm's response was lost,
   rerun `./publish.sh --push-tag` from the same clone. It pushes the tag only if it
   points at `HEAD` and npm's integrity matches the recorded one. If `npm publish`
   itself fails, the local tag is kept, since npm may still have accepted the upload:
   use `--push-tag` once npm shows the version, or delete the tag and rerun if it
   never does.
3. Optionally deploy the docs site and the apps when it asks.
4. After a stable release, move or remove the `beta` dist-tag if it points at an older
   prerelease.

The Android instrumented suite does not run in CI. Before a release, run it on a
device with `packages/audio-studio/scripts/run_tests.sh`.

### Maintenance releases

A patch for an older line is cut from a `release/audio-studio-<line>` branch, for
example `release/audio-studio-3.x`. The bump goes through a reviewed PR into that
branch, then `./publish.sh --branch <branch> --dist-tag <tag>` publishes from a clean
checkout of it. The script only checks the `release/audio-studio-` prefix; the reviewed
PR into the branch is what approves the release. The dist-tag is required there: use `latest` only while main has no newer stable
release (3.2.2 during the 4.0 betas), otherwise a line tag such as `v3`, so `latest`
keeps pointing at the newest major. Deploy prompts are skipped. Merge that branch back into main with a merge commit (not a
squash) before the next release from main, so the stable tag is an ancestor of
main and its fixes are not lost. 3.2.2 skipped this step and 4.0.0-beta.1 shipped
without its iOS ADTS final flush.

Main's ruleset requires linear history, so the repository owner turns that rule off
for the merge-back alone and turns it on again right after (#544).

### Major versions

| Major | First release | Why |
|---|---|---|
| 3 | 3.0.0, 2026-03-20 | Package renamed from `@siteed/expo-audio-studio` to `@siteed/audio-studio`, native module `ExpoAudioStream` to `AudioStudio`. Numbering continued from expo-audio-studio 2.18.x. |
| 4 | 4.0.0-beta.0, 2026-08-24 | iOS `startRecording`/`prepareRecording` reject with specific codes instead of `"ERROR"`. |

## Shim policy
The `@siteed/expo-audio-studio` shim re-exports everything from `@siteed/audio-studio`.
It is deprecated on npm and should not be published by default.
Only publish a shim version when there is an explicit backwards-compatibility reason, and deprecate that version immediately with `npm deprecate`.

During a new `@siteed/audio-studio` major prerelease, keep both deprecated
wrappers pinned to the latest stable audio-studio version. This intentionally
leaves stable and prerelease audio-studio entries in the root lockfile. Do not
replace the shim pins with `workspace:^`: Yarn would pack that as a range which
also accepts the next stable major, silently moving compatibility-wrapper users
onto a breaking release.
