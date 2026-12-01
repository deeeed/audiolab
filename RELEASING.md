# Releasing

## @siteed/audio-studio

Run `yarn release` from `packages/audio-studio/`. The script will guide you through:
1. Lint + build
2. Version bump + npm publish (@siteed/audio-studio)
3. Documentation generation (optional)
4. Playground app deploy (optional)

### Maintenance releases

A stable patch can be cut from a `release/<package>-<version>` branch while main
is on a prerelease. Merge that branch back into main with a merge commit (not a
squash) before the next release from main, so the stable tag is an ancestor of
main and its fixes are not lost. 3.2.2 skipped this step and 4.0.0-beta.1 shipped
without its iOS ADTS final flush.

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
