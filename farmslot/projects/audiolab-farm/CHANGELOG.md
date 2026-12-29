# Changelog

## Unreleased

- Recipe guidance covers checkouts that declare a physical iPhone as unable to record: UI runs there need no recording options and meet the publish gate's recording rule. A person still judges visual claims, from a screenshot that names the claim.
- Code review runs automatically, and findings go back to the worker for up to four fix rounds (one for branch updates). The publish gate for dev and bug-fix runs needs one passing review. A person can still override the gate with a written reason. Branch updates are reviewed too, on purpose, even when the merge was clean. Lightweight interactive dev runs skip both the review and the gate, so use the `reviewed` profile for work that will be published.
- Recipe guidance covers checkouts that record video by default on Android, simulators and web, and keep screenshots only on a physical iPhone.
- Recipe guidance covers physical phone runs: iPhone screenshot tools, recording limits, speed measurements, Mac load, detached runs and comparisons with `main`.
- Recipe runs start from a freshly launched app with a clean screen, and workers explain every error, fix the ones their change caused and rerun until none is unexplained. A run that fails this inspection cannot complete a task that needs proof. Bug baselines and branch updates follow the same rule.
- Slot setup moves submodules that are already checked out to the commit the checkout pins, so a Sherpa or Moonshine bump no longer leaves old native sources behind.
- Checklists list the required Learnings v1 fields for each kind, matching the product repo copy.
- Set `vars.knowledge_destination` to the product repo pack's `LEARNINGS.md`, matching `deeeed/audiolab`.
- Reconcile the live pack: execution-template checklists, static review, QA, runtime capabilities, changed-file CI, debrief config and portable paths in `project.json`, with hooks routed through `scripts/` and `setup/common.sh`.
- `prepare-web.sh` prefers a complete local Sherpa WASM build that matches `wasm-src`, falls back to the version-matched CDN package, and only warns when neither is available on a native slot.
- Changed-file CI honors `FARMSLOT_CI_BASE_REF`, sees both sides of renames, and runs the shared bridge tests.
- Native rebuild profiles prebuild the selected app, and slot setup installs dependencies on a fresh checkout.
- Worker templates use the `yarn recipe` CLI and name the selected proof attempt.
- Select Metro and runtime app root (`apps/playground` vs `apps/sherpa-voice`) from the task's target package and stop any mismatched-app Metro on the slot port before starting.
- PR-producing worker templates and shared task guidance record acceptance verdicts and derive recipe coverage before completion.
