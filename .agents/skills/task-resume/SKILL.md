---
name: task-resume
description: Discover and safely resume Farmslot-compatible tasks in the current checkout after compaction, restart, or agent switch
compatibility: Claude, Codex, Cursor, and Markdown skill runners with repo read and shell access
metadata:
  package: '@farmslot/skills'
allowed-tools: Read Bash(rg:*) Bash(node:*) Bash(git:*) Bash(farmslot:*) Bash(farmslot-agent:*)
---

# Task Resume

Restore **task context** after context compaction, a restart, or an agent switch. Works for both farm-dispatched and locally created tasks that follow the shared Farmslot task-directory contract.

Work in the current checkout unless the user explicitly names another slot or task directory.

## Step 1 — Discover Candidate Tasks

Search for task directories containing `CHECKLIST.md` and `TASK.md` (or `inputs/handoff.json`) under:

- `$FARMSLOT_TASK_DIR` (if set)
- `<checkout>/.task/`
- `<checkout>/temp/tasks/`

Tasks may be nested under flow directories (for example `.task/dev/<id>/` or `temp/tasks/fix-bug/<id>/`).

1. Rank candidates by the most recent modification time of `SIGNAL.json` or `CHECKLIST.md` (not by directory name).
2. Present recent candidates with:
   - task title or identifier
   - flow
   - recorded signal status (explicitly label `running` as **recorded status**, not proof a live worker is attached)
   - last updated timestamp
   - first unchecked checklist row
   - relative path
3. Recommend the most recent unfinished candidate and **ask the user to choose** (unless the user already specified an exact task directory).
4. If no task directories exist, ask for a task path or slot checkout — **do not** create a new task.

## Step 2 — Read Authoritative Task Files

For the selected task directory, read:

- `inputs/handoff.json` (if present)
- `inputs/worker-terminal-contract.json` (if present)
- `TASK.md`
- `CHECKLIST.md`
- `SIGNAL.json` (if present)
- relevant reports and manifests under `artifacts/`

Also inspect `git status` and the current branch (`git branch --show-current`) to verify checkout alignment.

Identify the first unchecked row in `CHECKLIST.md` and its prerequisites without rerunning already-completed steps unless evidence is missing or invalid.

## Step 3 — Verify Ownership & Terminal State

Before executing any work:

1. **Check ownership:**
   - For farm-dispatched runs, check run/session/slot state (for example via `farmslot run` / `farmslot slot`) and use Farmslot resume controls rather than spawning a duplicate worker.
   - For local/skill-created tasks, check for an active local agent session or process when available.
   - A stale `running` status in `SIGNAL.json` alone proves neither active ownership nor live progress.
   - Never send input to, restart, or attach to another live session without explicit user direction.
2. **Respect terminal states:**
   - `blocked`, `failed`, `done`, and `complete` are terminal states.
   - Summarize the terminal result and ask before reopening or continuing a terminal task.

## Step 4 — Recovery Brief & Safe Continuation

Output a concise recovery brief containing:

- **Identity:** task path, title, flow, branch, and template
- **Progress:** last marked checklist row and next unchecked row
- **Verified evidence:** existing artifacts and test/recipe receipts on disk
- **Blockers / risks:** any failed checks, dirty tree surprises, or stale runtime state
- **Next safe action:** the exact step to resume from

If the task is unowned and confirmed for resumption:

- Continue from the existing task files and `inputs/worker-terminal-contract.json`.
- Recheck uncertain runtime/service readiness before relying on stale cached sandbox state.
- Advance checklist progress and terminal state exclusively through `{{TASK_DIR}}/mark` or `farmslot-agent mark ...`.

## Hard Rules

- **Never** hand-edit `SIGNAL.json`.
- **Never** recreate the task directory or overwrite `CHECKLIST.md`.
- **Never** copy private conversation transcripts into task artifacts or require the previous agent session to resume from disk-backed task files.
- Look up a previous session or model only when relevant to recovery, using explicit run/attempt metadata rather than guessing from `TASK.md`.
