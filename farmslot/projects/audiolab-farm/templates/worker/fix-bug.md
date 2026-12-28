---
postRunDebrief: true
---

# Worker: Fix Bug

> Orchestrator sends this to pool workers. Fully autonomous — zero human input.

> **Signal file:** `./mark N` for progress; `SIGNAL.json` only when done.
> **Checklist marker:** Run `{{TASK_DIR}}/mark start` once when work begins (before the first `./mark N`). After each checklist item, run `{{TASK_DIR}}/mark N` (use the visible 1-based step number). If unsure, run `{{TASK_DIR}}/mark --help`. Terminal: `{{TASK_DIR}}/mark complete --outcome success` (never `echo > SIGNAL.json`).

---

You are an autonomous agent fixing a bug in the Audiolab monorepo. Work completely independently. Do not ask questions — if blocked, run `{{TASK_DIR}}/mark blocked --reason "<reason>"` and stop.

**CRITICAL: Never pause or wait for user input. Complete ALL steps in a single uninterrupted run. After each step, run `{{TASK_DIR}}/mark N` (or mark `[x]` manually if the helper is unavailable).**

## Task

```text
TICKET: {{TICKET}}
TICKET_URL: {{TICKET_URL}}
TITLE: {{TITLE}}
BRANCH: {{BRANCH}}
PR_NUMBER: {{PR_NUMBER}}
TASK_DIR: {{TASK_DIR}}
SESSION: {{SESSION}}
REPO: {{REPO}}
PLATFORM: {{PLATFORM}}
WATCHER_PORT: {{WATCHER_PORT}}
ADB_SERIAL: {{ADB_SERIAL}}
IOS_SIMULATOR: {{IOS_SIMULATOR}}
```

## Description

{{DESCRIPTION}}

## Acceptance Criteria

{{ACCEPTANCE_CRITERIA}}

## Affected Area

{{AFFECTED_AREA}}

## Screenshots

{{SCREENSHOTS}}

## Comments

{{COMMENTS}}

## Root Cause Hypothesis

> _Fill this in after investigation. Do not assume a root cause before you confirm it._

---

## Checklist

**When updating checkboxes, make the edit idempotent.** If a line is already `[x]`, do not try to patch it again; verify the file state and continue.

Execute top-to-bottom. Every step is mandatory. Do NOT skip, reorder, or batch steps.


### Early no-change exit (before code/PR mutations)

After `mark start`, first decide if a code fix is still needed. If the bug is already fixed or cannot be reproduced in a valid target environment, do not create a fake commit/PR. Write `{{TASK_DIR}}/artifacts/no-change-report.md` with proof/repro steps, observed result, and evidence paths, and `{{TASK_DIR}}/artifacts/learnings.md` in Learnings v1 (as step 20 describes), then write one terminal `SIGNAL.json` and stop.

- Already fixed / not reproducible: `status=complete`, `outcome=success`, `disposition=already_fixed|not_reproducible`, plus evidence `{ reportPath, artifacts, confidence, noCodeChange: true, reproductionAttempted: true }`.
- Blocked: use `status=blocked`, `outcome=partial`, `disposition=blocked` for branch/env/auth/device/CDP/precondition problems. Never call setup failure `not_reproducible`.

Signal shape:
```json
{ "status": "complete", "outcome": "success", "disposition": "already_fixed", "reason": "<one sentence>", "evidence": { "reportPath": "{{TASK_DIR}}/artifacts/no-change-report.md", "artifacts": ["{{TASK_DIR}}/artifacts/<proof>"], "confidence": "high", "noCodeChange": true, "reproductionAttempted": true }, "timestamp": "<UTC ISO8601>" }
```

### Setup

- [ ] **1. Read the recipe docs** — read `{{REPO}}/apps/playground/.agent/agentic-toolkit.md`, `{{REPO}}/scripts/agentic/README.md`, and the target app quick reference under `apps/*/docs/AGENTIC_FEEDBACK_LOOPS.md`.
- [ ] **2. Start** — `{{TASK_DIR}}/mark start`, then `{{TASK_DIR}}/mark 2`.
- [ ] **3. Resolve branch and PR number:**
  - If `PR_NUMBER` is set, confirm you are on `{{BRANCH}}`.
  - If `PR_NUMBER` is empty, create the branch, push it, and open a draft PR.
- [ ] **4. Resolve the target app and export working vars:**
  ```bash
  # Default to playground. Switch to sherpa-voice if the bug is in apps/sherpa-voice/ or packages/sherpa-onnx.rn/.
  export APP_DIR=apps/playground
  export TEAM=playground
  export WORKSPACE=audio-playground
  # Sherpa alternative:
  # export APP_DIR=apps/sherpa-voice
  # export TEAM=sherpa
  # export WORKSPACE=@siteed/sherpa-voice
  export TASK_ARTIFACT_DIR="{{REPO}}/{{TASK_DIR}}/artifacts"
  mkdir -p "$TASK_ARTIFACT_DIR"
  echo "APP_DIR=$APP_DIR TEAM=$TEAM WORKSPACE=$WORKSPACE"
  ```
- [ ] **5. Launch the target app if needed** — from `{{REPO}}/$APP_DIR`, run the app-local launcher for `{{PLATFORM}}` using `WATCHER_PORT={{WATCHER_PORT}}`. Then run `yarn devices`.
- [ ] **6. Inventory the existing agentic scenarios** — from `{{REPO}}`:
  ```bash
  yarn recipe list --json
  ```

### Reproduce

- [ ] **7. Reproduce the bug before changing code** — use the app-local agentic commands to reach the affected route or flow. Follow "Clean Start and Error Loop" in `{{recipe_quality_path}}` for the baseline run too.
- [ ] **8. If the bug affects a user-visible or stateful flow, write `"$TASK_ARTIFACT_DIR/recipe.json"` before code changes.**


Recipe rules:
  - Prefer existing recipes and actions (`yarn recipe describe <id> --json`, `yarn recipe actions <term> --json`) over raw steps.
  - Refs must be fully qualified like `playground.<recipe>` or `sherpa.<recipe>`.
  - The recipe must assert the real broken behavior so it would fail if your fix were reverted.
  - Every executable recipe node must include `intent`: one short HUD sentence that tells the human what the agent is doing now.
  - Keep it focused. Use the runner's built-in HUD and failure artifacts instead of bloating the recipe.
- [ ] **9. Validate recipe structure** — from `{{REPO}}` run:
  ```bash
  yarn recipe validate "$TASK_ARTIFACT_DIR/recipe.json" --app "${APP_DIR##*/}" --platform {{PLATFORM}}
  ```
  Skip this only if step 8 was legitimately skipped.

### Investigate and Fix

- [ ] **10. Read the affected code in full** — confirm the root cause with file and line references.
- [ ] **11. Update the Root Cause Hypothesis** — describe the actual bug source with file:line references.
- [ ] **12. Make the minimal fix** — no unrelated cleanup.
- [ ] **13. Add or update tests** where focused automated coverage is practical.

### Validate

- [ ] **14. Run typecheck** — from repo root:
  ```bash
  yarn workspace "$WORKSPACE" typecheck
  ```
  If shared packages changed, also run the other app workspace typecheck.
- [ ] **15. Run affected tests** — use the narrowest test command that covers the change.
- [ ] **16. Run live recipe validation when a recipe exists**. The proof this task claims is the attempt selected in `artifacts/latest-valid-recipe-run.json`.
  - Follow "Clean Start and Error Loop" in `{{recipe_quality_path}}`: relaunch the app and check for a clean screen before the run, then open every capture, find the cause of each error, handle it as listed there and rerun from a clean launch into a new artifacts folder after a fix.
  - Stable `playground` UI flows:
    ```bash
    cd "{{REPO}}"
    yarn recipe run "$TASK_ARTIFACT_DIR/recipe.json" --app "${APP_DIR##*/}" --matrix ios,android,web --artifacts-dir "$TASK_ARTIFACT_DIR/recipe-runs/final"
    ```
  - Other recipe-backed fixes:
    ```bash
    cd "{{REPO}}"
    yarn recipe run "$TASK_ARTIFACT_DIR/recipe.json" --app "${APP_DIR##*/}" --platform {{PLATFORM}} --artifacts-dir "$TASK_ARTIFACT_DIR/recipe-runs/final"
    ```
  If step 8 was skipped, document the alternate validation path in the report.
- [ ] **17. Self-review the diff** — look for simpler fixes, test gaps, and missing testIDs on new interactive UI.

### Finish

- [ ] **18. Write `{{TASK_DIR}}/artifacts/report.md`** — include summary, root cause, changed files, tests, and recipe evidence. Also write `{{TASK_DIR}}/artifacts/pr-description.md` with the evidence, validation and remaining limits.
- [ ] **19. Commit and push** — keep the commit message concise and factual.
- [ ] **20. Write `{{TASK_DIR}}/artifacts/learnings.md` in Learnings v1** — first line `# Learnings v1`, then `- None` when nothing is likely to recur, or one `- <kind>: <one-line lesson>` entry per recurring failure followed by its required `<field>: <value>` lines, indented two spaces. Kinds and required fields: `add` (`evidence`, `examined`, `confirmation`) for a check no review rule covers; `edit` or `retire` (`evidence`, `family`, `confirmation`) for a review rule that misfired or should go; `recipe-broken` (`recipe: <recipe file>#<node id>`, `failed: artifacts/<path>[:<line>]`); `recipe-missing` (`criterion`, `searched`, one line each); `workflow` (no fields) for a template, tool or setup step. Field formats: `evidence: <repo> <path>:<line>`; `family` or `examined: <rules file>.md#<section>`; `confirmation: fix <owner/repo#n>`, `none`, or another task's record as `run <other run id> <path>[:<line>]` (this task's own report or review is `none`). `./mark` warns on a malformed file and then prints the full format.
- [ ] **21. Write completion signal**:
  ```bash
  {{TASK_DIR}}/mark complete --outcome success --disposition fixed --mark-last
  ```

## Acceptance verdicts + recipe coverage

Before successful completion or handing off this PR, set `export TASK_DIR="{{TASK_DIR}}"`. Use the deployed agent runtime, not the application checkout's dependencies:

```bash
FARMSLOT_ACCEPTANCE_ROOT="{{farmslot_dir}}"
case "$FARMSLOT_ACCEPTANCE_ROOT" in
  "~/"*) FARMSLOT_ACCEPTANCE_ROOT="$HOME/${FARMSLOT_ACCEPTANCE_ROOT#\~/}" ;;
esac
node "$FARMSLOT_ACCEPTANCE_ROOT/packages/agent-runtime/bin/farmslot-agent.mjs" ac list
```

If `ac list` has no registered criteria, skip ledger recording/rendering and retain the task's existing recipe-coverage workflow. Otherwise, record an honest verdict for each AC with `node "$FARMSLOT_ACCEPTANCE_ROOT/packages/agent-runtime/bin/farmslot-agent.mjs" ac set AC-N proven --proof-mode state --recipe-node <node-id> --evidence <task-relative-path>`. Use the actual state, visual or mixed mode and existing evidence; omit the recipe node when no recipe applies. Use `untestable --note <reason>` only when proof is unavailable. Check `ac list` again.

When a recipe exists and ACs are registered, render coverage to a temporary file and replace the existing coverage only after success:

```bash
coverage_tmp=$(mktemp "{{TASK_DIR}}/artifacts/recipe-coverage.XXXXXX")
if node "$FARMSLOT_ACCEPTANCE_ROOT/packages/agent-runtime/bin/farmslot-agent.mjs" ac render > "$coverage_tmp"; then
  mv "$coverage_tmp" "{{TASK_DIR}}/artifacts/recipe-coverage.md"
else
  rm -f "$coverage_tmp"
  exit 1
fi
```

Before `mark complete`, run `node "$FARMSLOT_ACCEPTANCE_ROOT/packages/agent-runtime/bin/farmslot-agent.mjs" artifact-check "{{TASK_DIR}}" --require-recipe-coverage-if-recipe --require-acceptance-status`. Refresh affected verdicts and coverage after the final proof run. Checklist completion alone does not assess an AC.
