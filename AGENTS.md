# AGENTS.md

Canonical guidance for coding agents working in **audiolab** (formerly `expo-audio-stream`). `CLAUDE.md` is a symlink to this file.

## Repository Overview

Audio processing monorepo for React Native, Expo, and Web (recording, analysis, visualization, and on-device speech processing).

- **Core Packages:**
  - `@siteed/audio-studio` (`packages/audio-studio`) — Core recording, dual-stream PCM/compressed output, audio analysis, device management, and format conversion.
  - `@siteed/audio-ui` (`packages/audio-ui`) — React Native Skia audio visualizations (waveforms, spectrograms).
  - `@siteed/sherpa-onnx.rn` (`packages/sherpa-onnx.rn`) — On-device speech-to-text, TTS, and diarization.
  - `@siteed/moonshine.rn` (`packages/moonshine.rn`) — Moonshine speech transcription and intent recognition (iOS, Android, web).
  - `@siteed/tinyasr.rn` (`packages/tinyasr.rn`) — TinyASR speech transcription and language identification (iOS, Android, web).
  - `@siteed/react-native-essentia` (`packages/react-native-essentia`) — Deprecated; kept for reference only. Do not release or publish.
- **Applications:**
  - `apps/playground` (`audio-playground`) — Main demo and validation app showcasing all packages.
  - `apps/sherpa-voice` (`@siteed/sherpa-voice`) — On-device ASR, TTS, and diarization app.
  - `apps/minimal` & `apps/essentia-demo` — Minimal integration and legacy Essentia examples.

## Essential Commands

```bash
yarn install                                        # Install workspace dependencies
./scripts/setup-lfs.sh                              # Fetch Git LFS ONNX/audio assets
yarn check                                          # Full local CI parity (types, lint, tests, recipes, manifests)
yarn check:deps                                     # Enforce singleton deps + Hermes V1 version pin

# Single-package build/typecheck/test/lint (~1.5s; prefer over full-repo tsc --noEmit)
yarn workspace @siteed/audio-studio build           # Also: typecheck, test, lint
yarn workspace @siteed/audio-ui build               # Also: typecheck, lint
yarn workspace @siteed/moonshine.rn typecheck       # Also: test
yarn workspace @siteed/sherpa-onnx.rn typecheck     # Also: test, lint
yarn workspace @siteed/tinyasr.rn typecheck         # Also: test, lint
yarn workspace audio-playground typecheck           # Also: lint, test:config

# Run playground app (always build workspace deps first)
cd apps/playground && yarn build:deps && yarn start
```

## Farmslot Validation & Recipe Workflow

When running inside a Farmslot task (`audiolab-farm`, pack in `farmslot/projects/audiolab-farm/`):

- **Task Contract:** Active task instructions, checklist, and required outputs live under `.task/<flow>/<id>/` (`TASK.md`, `CHECKLIST.md`, `inputs/worker-terminal-contract.json`).
- **Progress & Signaling:** Track steps and emit terminal state exclusively through `<task-dir>/mark` (`farmslot-agent`) — e.g. `mark start`, `mark N`, `mark complete --mark-last`, or `mark blocked --reason "..."`. Never hand-edit `SIGNAL.json` or acceptance ledger rows. Before `mark complete`, verify required artifacts with `farmslot-agent artifact-check "$TASK_DIR" --contract "$TASK_DIR/inputs/worker-terminal-contract.json" --terminal complete`.
- **Agent Skills:** `.agents/skills/` holds copies of the worker skills from `@farmslot/skills` 0.16.0: `task-resume` (recover after a restart or compaction), `recipe-doctor`, `recipe-harness`, `recipe-quality`, `farmslot-drop` and `farmslot-session`. Refresh with `npx --package=@farmslot/skills@0.16.0 farmslot-skills install --mode copy --force --target . --layout agents --include task-resume,recipe-doctor,recipe-harness,recipe-quality,farmslot-drop,farmslot-session`, then verify with `npx --package=@farmslot/skills@0.16.0 farmslot-skills check --target . --layout agents`.
- **Executable Recipes:** Shared Recipe Protocol v1 graphs live under `scripts/agentic/recipe/`. Discover, validate, and run them from the repo root (or with the `yarn recipe:*` aliases inside `apps/playground` and `apps/sherpa-voice`):
  ```bash
  yarn recipe list --json
  yarn recipe describe <id> --json
  yarn recipe actions <term> --json
  yarn recipe:validate
  yarn test:recipes
  yarn recipe run <id> --app playground|sherpa-voice --platform web|ios|android --device <target> --artifacts-dir <dir>
  ```
  App-level aliases in `apps/playground` and `apps/sherpa-voice`: `yarn recipe:list`, `yarn recipe:doctor`, `yarn recipe:manifest`, `yarn recipe:validate`, `yarn recipe:dry-run`, `yarn recipe:run <id>`, and `yarn recipe:matrix <id>`.
- **Slots, Ports & Artifacts:** Pass the slot's assigned `METRO_PORT`, `WATCHER_PORT`, and `CDP_PORT` explicitly, acquire runtime capability leases (`metro`, `web.ui`, `ios.device`, `android.device`, or physical device) before proof, and retain artifacts under `<task-dir>/artifacts/recipe-runs/`. Validate retained packages with:
  ```bash
  farmslot recipe artifacts validate <artifact-dir> --require-runner-provenance
  ```
- **Low-level CDP & Device Debugging:** See [`docs/agentic-validation.md`](docs/agentic-validation.md) for CDP bridge commands, fire-and-store async probes, recording-via-CDP patterns, physical device connectivity, and incremental Gradle builds. See also [`scripts/agentic/README.md`](scripts/agentic/README.md), [`scripts/agentic/recipe/README.md`](scripts/agentic/recipe/README.md), [`apps/playground/docs/AGENTIC_FEEDBACK_LOOPS.md`](apps/playground/docs/AGENTIC_FEEDBACK_LOOPS.md), and [`packages/audio-studio/docs/TESTING_STRATEGY.md`](packages/audio-studio/docs/TESTING_STRATEGY.md).

## HARD RULE: No Library Change Merges Without On-Device Validation

**Every change to library runtime code must be validated on every platform it affects before merging. No exceptions — not "tests pass", not "reviewer approved", not "gap noted in the PR body".**

- **Covered scope:**
  - Android/iOS runtime (`packages/*/android/`, `packages/*/ios/`, `packages/*/cpp/`, shipped `packages/*/src/**`): validate on that platform's device or simulator.
  - Web-only runtime (`*.web.*`): validate in the web playground; a mobile run proves nothing about web.
  - Build/packaging changes (config plugins, Metro config, podspecs, `build.gradle`, `package.json` `files`/deps — anywhere in the repo): covered on every affected platform.
  - Docs, tests, and CI-only changes inside `packages/**`: no device run required, provided nothing else rides along in the same PR.
- **Required before completion or merge:**
  1. Build and install from the branch and prove the install is fresh (timestamp/bundle check — see [`docs/agentic-validation.md`](docs/agentic-validation.md)).
  2. Exercise the changed path via recipe or CDP bridge and capture concrete runtime evidence (file URI, byte count, duration, returned field — not "did not crash").
  3. Capture native logs **across** the run (not after it) and verify no native errors/exceptions.
  4. State explicitly in the PR what the evidence proves and what it does not.
  5. Do not mark the task complete and do not merge until steps 1–4 are done.

If validation seems impossible, assume that conclusion is wrong and investigate first (#436 was initially treated as a validation blocker before being traced to a Hermes runtime bug and fixed).

## Dependency Strategy (Expo / React Native)

This monorepo uses Yarn 4 with `nodeLinker: node-modules` and `nmHoistingLimits: workspaces`. Duplicate copies of singleton packages (`react`, `react-native`, React Navigation) inside workspace `node_modules` cause silent context Symbol mismatches (`<Stack>` / `<SceneView>` "Element type is invalid").

- Root `package.json` `resolutions` pins `react` and `react-dom` to a single version.
- Expo Router (SDK 56+; currently SDK 58) bundles React Navigation internals — import `expo-router/react-navigation`, `expo-router/js-tabs`, and `expo-router/stack` in app code rather than direct `@react-navigation/*` packages (keep `@react-navigation/native` only when an external non-router peer like `@siteed/design-system` requires it).
- `apps/playground/metro.config.cjs` resolves `react`/`react-dom` from the playground root and blocklists nested workspace duplicates under `packageRoots`.
- `yarn check:deps` runs `scripts/check-runtime-deps.sh` (singleton check) and `scripts/check-hermes-version.mjs` (Hermes V1 pin). Run after every dependency change.

When bumping Expo or React Native: (1) run `yarn expo install --check`, (2) migrate any direct `@react-navigation/*` app imports to Expo Router entrypoints, (3) run `yarn install && yarn check:deps` (refreshing the Hermes pin after re-validating `record-max-duration-validation`), and (4) add any offending duplicate to root `resolutions`.

## Agent Constraints & Rules

- **Core constraints:** Never implement unsolicited changes; always verify claims in source code; minimize diffs; fix root causes rather than workarounds; real testing only (no simulated results); never add AI attribution in commits, PR descriptions, or code comments.
- **Native module boundary:** Pass only plain JSON-serializable objects, primitives, and arrays across Expo native module calls — never `logger`, `ArrayBuffer`, functions, or class instances (breaks Kotlin conversion on Android).
- **Device targeting & cross-platform:** Always pass explicit `--device <name>` (or slot-injected `IOS_DEVICE_UDID` / `ADB_SERIAL`); fail loudly on mismatch instead of falling through to another platform. Never assume iOS and Android behave identically — test both for UI/navigation changes. Disconnect VPNs during iOS E2E runs.
- **Build & prebuild hygiene:** Run `yarn build:deps` in `apps/playground` before dev; native changes need `pod install` (iOS) or Gradle sync (Android). Run `expo prebuild` only inside the target app (`apps/playground/`), never from monorepo root, and avoid `expo prebuild --clean --platform android` to "fix" build errors (see [`docs/agentic-validation.md`](docs/agentic-validation.md)).
- **Protected files (verify CDP bridge still works before modifying):** `scripts/agentic/cdp-bridge.mjs`, `apps/playground/scripts/agentic/cdp-bridge.mjs`, `apps/playground/scripts/agentic/web-browser.mjs`, `apps/playground/.detoxrc.js`, and root `/index.js`. Do not change `__AGENTIC__` APIs without updating all callers.
