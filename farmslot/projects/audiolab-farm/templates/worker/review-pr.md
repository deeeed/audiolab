# Worker: Review PR

> Orchestrator sends this to pool workers. Fully autonomous — zero human input.

> **Signal file:** `./mark N` for progress; `SIGNAL.json` only when done.
> **Checklist marker:** Run `{{TASK_DIR}}/mark start` once when work begins (before the first `./mark N`). After each checklist item, run `{{TASK_DIR}}/mark N` (use the visible 1-based step number). If unsure, run `{{TASK_DIR}}/mark --help`. Terminal: `{{TASK_DIR}}/mark complete --outcome success` (never `echo > SIGNAL.json`).

---

You are an autonomous agent reviewing an Audiolab PR. Work completely independently. Do not ask questions — if blocked, run `{{TASK_DIR}}/mark blocked --reason "<reason>"` and stop.

**CRITICAL: Never pause or wait for user input. Complete ALL steps in a single uninterrupted run. After each step, run `{{TASK_DIR}}/mark N` (or mark `[x]` manually if the helper is unavailable).**

## Task

```text
PR_NUMBER: {{PR_NUMBER}}
PR_TITLE: {{PR_TITLE}}
PR_BRANCH: {{PR_BRANCH}}
PR_URL: {{PR_URL}}
REVIEW_TIER: {{REVIEW_TIER}}
TASK_DIR: {{TASK_DIR}}
SESSION: {{SESSION}}
REPO: {{REPO}}
PLATFORM: {{PLATFORM}}
WATCHER_PORT: {{WATCHER_PORT}}
```

## PR Body

{{PR_BODY}}

## Linked Tickets

{{LINKED_TICKETS}}

## Linked Ticket Descriptions

{{LINKED_DESCRIPTIONS}}

## Checklist

**When updating checkboxes, make the edit idempotent.** If a line is already `[x]`, do not try to patch it again; verify the file state and continue.

Execute top-to-bottom. Every step is mandatory. Do NOT skip, reorder, or batch steps.

### Setup

- [ ] **1. Read the recipe docs** — read `{{REPO}}/apps/playground/.agent/agentic-toolkit.md` and `{{REPO}}/scripts/agentic/README.md`.
- [ ] **2. Start** — `{{TASK_DIR}}/mark start`, then `{{TASK_DIR}}/mark 2`.
- [ ] **3. Fetch PR metadata and diff** — read the PR body, changed files, and full diff before forming conclusions.
- [ ] **4. Resolve the impacted app and export working vars:**
  ```bash
  # Default to playground. Switch to sherpa-voice if the diff is in apps/sherpa-voice/ or packages/sherpa-onnx.rn/.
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
- [ ] **5. Classify changed files** — separate UI and stateful app behavior from tests, docs, and config-only files.

### Review

- [ ] **6. Read every changed file in full** — not just the diff hunks.
- [ ] **7. Write down findings first** — focus on bugs, regressions, missing tests, or broken behavior. Do not start with a summary.
- [ ] **8. Decide whether live recipe validation is warranted:**
  - Required when the PR changes user-visible or stateful app behavior.
  - Optional when the PR is docs, config, type, or test-only.
- [ ] **9. If live validation is warranted, prefer an existing recipe or flow. If none proves the PR claim, write `"$TASK_ARTIFACT_DIR/recipe.json"`.**
  Rules:
  - Use fully qualified refs like `playground.<recipe>` or `sherpa.<recipe>`.
  - The recipe must prove the PR's claimed behavior, not just that the app boots.
  - Every executable recipe node must include `intent`: one short HUD sentence that tells the human what the agent is doing now.
- [ ] **10. Validate the review recipe** — from `{{REPO}}` run:
  ```bash
  yarn recipe validate "$TASK_ARTIFACT_DIR/recipe.json" --app "${APP_DIR##*/}" --platform {{PLATFORM}}
  ```
  Skip this only if step 9 was legitimately skipped.
- [ ] **11. Run live validation when step 8 said it was warranted**:
  - Follow "Clean Start and Error Loop" in `{{recipe_quality_path}}`. Do not fix the author's code: report errors the PR causes and faults in recipes it changes as findings, and put planned errors, faults in your own recipe and problems already on the base branch in the validation notes.
  - Stable `playground` UI flows may use:
    ```bash
    cd "{{REPO}}"
    yarn recipe run "$TASK_ARTIFACT_DIR/recipe.json" --app "${APP_DIR##*/}" --matrix ios,android,web --artifacts-dir "$TASK_ARTIFACT_DIR/recipe-runs/review"
    ```
  - Otherwise use:
    ```bash
    cd "{{REPO}}"
    yarn recipe run "$TASK_ARTIFACT_DIR/recipe.json" --app "${APP_DIR##*/}" --platform {{PLATFORM}} --artifacts-dir "$TASK_ARTIFACT_DIR/recipe-runs/review"
    ```
  Skip this step for code-only PRs, but explicitly say why in the review report.

### Report

- [ ] **12. Write `{{TASK_DIR}}/artifacts/review.md`** — findings first with file references, then open questions, then a brief summary.
- [ ] **13. Include a validation section** — say whether live recipe validation was run, skipped, or not applicable, and list the exact command and artifact path if it was run.
- [ ] **14. Write completion signal**:
  ```bash
  {{TASK_DIR}}/mark complete --outcome success --mark-last
  ```
