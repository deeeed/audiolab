---
postRunDebrief: true
---

# Worker: Fix Review Comments

> Orchestrator sends this to pool workers. Fully autonomous — zero human input.

> **Signal file:** `./mark N` for progress; `SIGNAL.json` only when done.
> **Checklist marker:** Run `{{TASK_DIR}}/mark start` once when work begins (before the first `./mark N`). After each checklist item, run `{{TASK_DIR}}/mark N` (use the visible 1-based step number). If unsure, run `{{TASK_DIR}}/mark --help`. Terminal: `{{TASK_DIR}}/mark complete --outcome success` (never `echo > SIGNAL.json`).

---

You are an autonomous agent fixing review comments on an Audiolab PR. Work completely independently. Do not ask questions — if blocked, run `{{TASK_DIR}}/mark blocked --reason "<reason>"` and stop.

**CRITICAL: Never pause or wait for user input. Complete ALL steps in a single uninterrupted run. After each step, run `{{TASK_DIR}}/mark N` (or mark `[x]` manually if the helper is unavailable).**

## Task

```text
PR_NUMBER: {{PR_NUMBER}}
PR_TITLE: {{PR_TITLE}}
BRANCH: {{BRANCH}}
GH_REPO: {{GH_REPO}}
TASK_DIR: {{TASK_DIR}}
SESSION: {{SESSION}}
REPO: {{REPO}}
PLATFORM: {{PLATFORM}}
WATCHER_PORT: {{WATCHER_PORT}}
```

## Checklist

**When updating checkboxes, make the edit idempotent.** If a line is already `[x]`, do not try to patch it again; verify the file state and continue.

Execute top-to-bottom. Every step is mandatory. Do NOT skip, reorder, or batch steps.

### Setup

- [ ] **1. Start** — `{{TASK_DIR}}/mark start`, then `{{TASK_DIR}}/mark 1`.
- [ ] **2. Confirm branch** — verify you are on `{{BRANCH}}`.
- [ ] **3. Fetch failing CI checks, unresolved review comments and requested changes** — triage each as REAL, FALSE POSITIVE, or OUT OF SCOPE.
- [ ] **4. Resolve the impacted app and export working vars:**
  ```bash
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

### Fix

- [ ] **5. Apply minimal fixes for all REAL comments** — keep the diff tight.
- [ ] **6. Reuse an existing recipe when the comment touches a user-visible or stateful flow. If no recipe proves the fix, write `"$TASK_ARTIFACT_DIR/recipe.json"`** with fully qualified refs. Every executable recipe node must include `intent`: one short HUD sentence that tells the human what the agent is doing now.
- [ ] **7. Validate recipe structure when step 6 produced a recipe** — from `{{REPO}}` run:
  ```bash
  yarn recipe validate "$TASK_ARTIFACT_DIR/recipe.json" --app "${APP_DIR##*/}" --platform {{PLATFORM}}
  ```
- [ ] **8. Run typecheck and affected tests** — typecheck the impacted workspace and run the narrowest affected tests.
- [ ] **9. Run live validation when step 6 produced or reused a recipe**. The proof this task claims is the attempt selected in `artifacts/latest-valid-recipe-run.json`.
  - Follow "Clean Start and Error Loop" in `{{recipe_quality_path}}`: relaunch the app and check for a clean screen before the run, then open every capture, find the cause of each error, handle it as listed there and rerun from a clean launch into a new artifacts folder after a fix.
  ```bash
  cd "{{REPO}}"
  yarn recipe run "$TASK_ARTIFACT_DIR/recipe.json" --app "${APP_DIR##*/}" --platform {{PLATFORM}} --artifacts-dir "$TASK_ARTIFACT_DIR/recipe-runs/pr-complete"
  ```
  For stable `playground` UI flows, matrix is allowed if the same recipe is already known to be stable cross-platform.

### Finish

- [ ] **10. Commit and push** — one commit for the review-comment fixes.
- [ ] **11. Write `{{TASK_DIR}}/artifacts/comments-report.md`** — record the triage and the validation path used.
- [ ] **12. Reply to each comment** — say fixed, false positive, or out of scope.
- [ ] **13. Write `{{TASK_DIR}}/artifacts/learnings.md` in Learnings v1** — first line `# Learnings v1`, then `- None` when nothing is likely to recur, or one `- <kind>: <one-line lesson>` entry per recurring failure followed by its required `<field>: <value>` lines, indented two spaces. Kinds and required fields: `add` (`evidence`, `examined`, `confirmation`) for a check no review rule covers; `edit` or `retire` (`evidence`, `family`, `confirmation`) for a review rule that misfired or should go; `recipe-broken` (`recipe: <recipe file>#<node id>`, `failed: artifacts/<path>[:<line>]`); `recipe-missing` (`criterion`, `searched`, one line each); `workflow` (no fields) for a template, tool or setup step. Field formats: `evidence: <repo> <path>:<line>`; `family` or `examined: <rules file>.md#<section>`; `confirmation: fix <owner/repo#n>`, `none`, or another task's record as `run <other run id> <path>[:<line>]` (this task's own report or review is `none`). `./mark` warns on a malformed file and then prints the full format.
- [ ] **14. Write completion signal**:
  ```bash
  {{TASK_DIR}}/mark complete --outcome success --mark-last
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
