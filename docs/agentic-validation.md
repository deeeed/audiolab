# Agentic Validation & Device Debugging Cookbook

Low-level CDP bridge workflows, fire-and-store async patterns, device verification, and native build/connectivity rules for `audiolab`.

For high-level repo rules and the Farmslot recipe workflow, see [`AGENTS.md`](../AGENTS.md). For the app-level `__AGENTIC__` API and `testID` registry, see [`apps/playground/docs/AGENTIC_FEEDBACK_LOOPS.md`](../apps/playground/docs/AGENTIC_FEEDBACK_LOOPS.md) and [`apps/playground/docs/AGENT_STARTING_TEMPLATE.md`](../apps/playground/docs/AGENT_STARTING_TEMPLATE.md). If this file and `AGENTIC_FEEDBACK_LOOPS.md` disagree, fix the disagreement rather than picking one.

## CDP Bridge Basics

All helper scripts run from `apps/playground/` and accept `--device <name>` for multi-device targeting. Fail loudly when a device filter does not match; never silently fall through to another platform.

```bash
node scripts/agentic/cdp-bridge.mjs list-devices      # List connected targets
scripts/agentic/start-metro.sh                        # Start Metro (:7365)
scripts/agentic/app-navigate.sh "/(tabs)/record"      # Navigate
scripts/agentic/app-state.sh state                    # Query app state
scripts/agentic/app-state.sh eval "__AGENTIC__.getState()"
scripts/agentic/screenshot.sh my-label                # Capture screenshot
scripts/agentic/reload-metro.sh                       # Reload after JS edits
scripts/agentic/native-logs.sh android|ios            # Inspect Kotlin/Swift logs
```

Use `app-state.sh eval-async` for a single Promise-returning expression, or the fire-and-store pattern below when a workflow needs intermediate state and a stored terminal outcome.

## Native Module Validation (Fire-and-Store Pattern)

The root `scripts/agentic/cdp-bridge.mjs` passes `awaitPromise: false` because Hermes CDP does not implement promise awaiting. Built-in native test helpers return `{ op, status: 'pending' }` immediately and store their terminal result for polling via `getLastResult()`.

Always pass the same unique `--device "$DEVICE"` filter on both the start and poll calls: when multiple inspector targets are connected, unfiltered `app-state.sh` commands broadcast across targets (`ADB_SERIAL` alone does not filter them).

```bash
DEVICE="Pixel 6a"   # Replace with a unique target name from `cdp-bridge.mjs list-devices`

# Test extractPreview (also exercises extractAudioAnalysis)
scripts/agentic/app-state.sh --device "$DEVICE" eval "__AGENTIC__.testExtractPreview()"
sleep 5
scripts/agentic/app-state.sh --device "$DEVICE" eval "__AGENTIC__.getLastResult()"

# Test extractAudioData
scripts/agentic/app-state.sh --device "$DEVICE" eval "__AGENTIC__.testExtractAudioData()"
sleep 3
scripts/agentic/app-state.sh --device "$DEVICE" eval "__AGENTIC__.getLastResult()"

# Test trimAudio
scripts/agentic/app-state.sh --device "$DEVICE" eval "__AGENTIC__.testTrimAudio()"
sleep 5
scripts/agentic/app-state.sh --device "$DEVICE" eval "__AGENTIC__.getLastResult()"

# Test extractMelSpectrogram (Android only)
scripts/agentic/app-state.sh --device "$DEVICE" eval "__AGENTIC__.testExtractMelSpectrogram()"
sleep 5
scripts/agentic/app-state.sh --device "$DEVICE" eval "__AGENTIC__.getLastResult()"
```

Poll `__AGENTIC__.getLastResult()` until `status` is `'success'` or `'error'`, and always inspect `native-logs.sh android` (or `ios`) for bridge exceptions after running native probes.

## Recording via CDP & Hermes Version Pin

### Background (#436)

The Hermes SIGSEGV in #436 was a debugger use-after-free in Hermes V1 `250829098.0.16`: `Runtime.evaluate` compiled transient source while full debug info was enabled, borrowing the CDP request buffer after the request released it and crashing later in `CodeBlock::getDebugSourceLocationsOffset()` during a microtask checkpoint. Hermes `250829098.0.17` (and `260318099.0.2+`) copies retained eval source. React Native 0.88.1 ships `260318099.0.5`, so the stock runtime and compiler work without patches or resolutions.

- `scripts/check-hermes-version.mjs` (run by `yarn check:deps`) pins the Hermes runtime, tag, and compiler versions shipped by React Native 0.88.1.
- When bumping React Native, verify the new Hermes still copies retained eval source, update the pin, and rerun the Android and iOS `record-max-duration-validation` recipe matrix.
- The `playground.record-max-duration-validation` recipe (continuous CDP polling, two starts, manual stop, and auto-stop) is the regression check for #436. A lost inspector target during audio delivery is a failure even if Android restarts the foreground service afterward.

### Fire-and-Store Recording Recipe

Run from `apps/playground/`. Always quote a real device name (`--device <name>` unquoted is shell redirection):

```bash
# 1. Schedule start (at 1.5s) -> record (~3s) -> stop and stash the terminal outcome in globalThis.__V.
scripts/agentic/app-state.sh --device "Pixel 6a" eval "(() => { globalThis.__V = {}; setTimeout(async () => { try { const r = await __AGENTIC__.startRecording({ sampleRate: 44100, channels: 1 }); if (r && r.error) { globalThis.__V = { err: r.error }; return } await new Promise(r2 => setTimeout(r2, 3000)); const s = await __AGENTIC__.stopRecording(); globalThis.__V = (s && s.error) ? { err: s.error } : { uri: s.fileUri, size: s.size, dur: s.durationMs } } catch (e) { globalThis.__V = { err: String(e) } } }, 1500); return 'scheduled' })()"

# 2. Poll inside the recording window (~3s in, while the 1.5s..4.5s recording is active).
sleep 3
scripts/agentic/app-state.sh --device "Pixel 6a" state      # -> isRecording: true, durationMs > 0

# 3. Wait past the scheduled stop, then read the stored outcome and confirm the recorder released.
sleep 7
scripts/agentic/app-state.sh --device "Pixel 6a" eval "JSON.stringify(globalThis.__V)"
scripts/agentic/app-state.sh --device "Pixel 6a" state      # -> isRecording: false
```

Important caveats:
- The bridge catches internally and **returns** `{ error }` instead of rejecting, so a bare `try/catch` never fires — check `r?.error` and `s?.error` explicitly or a failed call reads as `{}`.
- Both success and error paths write `__V`; repeat the poll if it still reads `{}`.

## Proving Fresh Installs & Capturing Native Logs

Use these commands to satisfy the mandatory on-device validation rule in [`AGENTS.md`](../AGENTS.md):

### Fresh Install Proof

- **Android** — resolve the serial first and always pass `-s` (bare `adb` errors or hits the wrong device when multiple are attached):
  ```bash
  MATCHES=$(adb devices -l | grep -iE "Pixel[ _]6a" | awk '{print $1}')
  [ "$(printf '%s\n' "$MATCHES" | grep -c .)" -eq 1 ] || { echo "ambiguous: $MATCHES"; exit 1; }
  SERIAL="$MATCHES"
  adb -s "$SERIAL" shell dumpsys package net.siteed.audioplayground.development | grep lastUpdateTime
  ```
  Compare `lastUpdateTime` to your build time.
- **iOS simulator** — reinstall via `xcrun simctl install <udid> <path-to-.app>` and relaunch. A rebuilt `.app` that was never reinstalled validates nothing.
- **iOS physical device** — install via `xcrun devicectl device install app --device <UDID> <path-to-.app>`, launch with `--payload-url` below, and confirm the installed bundle version with `xcrun devicectl device info apps --device <UDID>`.

### Native Log Capture (Across the Run, Not After)

- **Android** — `adb -s "$SERIAL" logcat` reads a finite ring buffer that noisy runs can overwrite. Raise the buffer (`adb -s "$SERIAL" logcat -G 16M`) or stream forward during the run (`adb -s "$SERIAL" logcat > run.log &`). Always pass `-s "$SERIAL"`.
- **iOS simulator** — use `xcrun simctl spawn <udid> log show --last <n>m --predicate 'processImagePath CONTAINS "AudioDevPlayground"'` (`native-logs.sh ios` is forward-only and misses anything logged before it started).
- **iOS physical device** — launch with `--console` *before* exercising the path (`Logger.swift` uses `print`, so library logs stream through stdout/stderr):
  ```bash
  xcrun devicectl device process launch --device <UDID> --console \
    --payload-url "exp+audioplayground-development://expo-development-client/?url=http%3A%2F%2F<MAC_LAN_IP>%3A7365" \
    <bundle-id> | tee run.log
  ```
  Alternatively use Console.app or collect post-hoc diagnostics with `xcrun devicectl device sysdiagnose --device <UDID>`. If logs were not captured, state that explicitly rather than presenting partial logs as full coverage.

## Physical Device Connectivity (Metro on :7365)

### Android Physical Device
- Do **not** run `adb reverse tcp:8081 tcp:7365` (conflicts with other RN apps, and `expo run:android` resets reverse mappings).
- Prefer LAN IP deep-link over ADB reverse tunneling (tunneling is less reliable for HTTP/WebSocket):
  ```bash
  adb shell am start -a android.intent.action.VIEW \
    -d "exp+audioplayground-development://expo-development-client/?url=http://<MAC_LAN_IP>:7365"
  ```
- If using ADB reverse, forward `adb reverse tcp:7365 tcp:7365` and re-run it after every `expo run:android`.
- Disconnect Wi-Fi ADB (`adb disconnect <ip>:5555`) before commands to prevent device-selection hangs.
- After clearing app data, re-grant mic permission: `adb shell pm grant <pkg> android.permission.RECORD_AUDIO`.
- Relaunch after force-stop with `adb shell am start <package>/.MainActivity`.

### Android Metro Port Resource Override
- `ReactAndroid` ships a static `values.xml` with `react_native_dev_server_port = 8081`, which beats `resValue()` in cached builds.
- `apps/playground/plugins/withMetroPort.cjs` writes `app/src/main/res/values/dev_server_port.xml` so app resources override library resources.
- After changing port config, run `./gradlew :app:clean :app:installDebug` (incremental builds can serve stale resources).
- Verify the built APK with `aapt dump resources app-debug.apk | grep react_native_dev_server_port` (`0x1cc5` = `7365`, `0x1f91` = `8081`).

### iOS Physical Device
- Do **not** patch `RCTDefines.h` or `setPort.sh` — React-Core is a prebuilt binary in Expo 54+, so header patches have no effect.
- Never use `localhost` for a physical device (that points to the phone itself).
- `plugins/withMetroPortIOS.cjs` injects `RCTBundleURLProvider.sharedSettings().jsLocation` with the Mac's LAN IP. Verify `ios/<Scheme>/AppDelegate.swift` contains `jsLocation` with the expected IP after prebuild.
- Launch with `--payload-url`:
  ```bash
  xcrun devicectl device process launch --device <UDID> --terminate-existing \
    --payload-url "exp+audioplayground-development://expo-development-client/?url=http%3A%2F%2F<MAC_LAN_IP>%3A7365" \
    <bundle-id>
  ```

## Fast Incremental Android Builds

Avoid full `yarn android` rebuilds (5–10 min) for single-module Kotlin/Java edits:

```bash
cd apps/playground/android
./gradlew :siteed-audio-studio:assembleDebug :app:installDebug   # @siteed/audio-studio (~1-2 min)
./gradlew :sherpa-onnx-rn:assembleDebug :app:installDebug        # @siteed/sherpa-onnx.rn (~1-2 min)
./gradlew :app:installDebug                                      # Reinstall only (or after copying prebuilt .so files)
```

## EAS, Prebuild & iOS Simulator Conventions

- Run all `expo prebuild` and native build commands from `apps/playground/` (or the target app), **never** from the monorepo root (root prebuild creates spurious `/app.json` and `/eas.json`).
- Do **not** run `expo prebuild --clean` before a local EAS build (`eas build --local` manages its own temp directory).
- Do **not** run `expo prebuild --clean --platform android` to "fix" build issues — it wipes the gitignored platform directory and can drop autolinked dependencies (e.g., `expo-splash-screen` → `ClassNotFoundException`). Prefer `yarn expo prebuild --platform android` (without `--clean`) to re-link after dependency changes; if `--clean` is used, check logcat for `ClassNotFoundException` first.
- Local production builds: `yarn build:ios:production:local` / `yarn build:android:production:local` (in `apps/playground/`).
- Switch iOS variants only via setup scripts (`yarn setup:development` / `yarn setup:production`). Restore an accidental production prebuild with `git checkout -- apps/playground/ios/`. Workspace names show the active variant (`AudioDevPlayground.*` = dev/preview, `AudioPlayground.*` = production).
- Standard iOS simulator model for screenshot/Detox workflows is **iPhone 16 Pro Max** (`yarn setup:ios-simulator`). Do not change it without updating `apps/playground/.detoxrc.js`, `apps/playground/scripts/setup-simulators.sh`, and `apps/playground/scripts/generate-screenshots.sh`.
