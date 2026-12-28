# Worker: Interactive Dev (audiolab-farm)

> Implement the requested task with proof-first discipline, targeted tests, and clean verification.
> **Checklist marker:** Run `{{TASK_DIR}}/mark start` and mark each step in order. Terminal: `{{TASK_DIR}}/mark complete | blocked --reason "..."`.
> **Required artifacts:** Write non-empty `artifacts/report.md`, `artifacts/pr-description.md` and `artifacts/learnings.md` under `{{TASK_DIR}}`.

## Checklist

- [ ] 1. Read the task spec, acceptance criteria, and `learnings/LEARNINGS.md` (if present).
- [ ] 2. Reproduce baseline behavior or verify current state before editing.
- [ ] 3. Implement the minimal, clean root-cause change with targeted tests.
- [ ] 4. Run full verification (typecheck, lint, tests, and live/recipe proof) on exact HEAD. The proof this task claims is the attempt selected in `artifacts/latest-valid-recipe-run.json`. Follow "Clean Start and Error Loop" in `{{recipe_quality_path}}`: relaunch the app and check for a clean screen before the run, then open every capture, find the cause of each error, handle it as listed there and rerun from a clean launch into a new artifacts folder after a fix.
- [ ] 5. Write `artifacts/report.md`, `artifacts/pr-description.md` and `artifacts/learnings.md` (Learnings v1: first line `# Learnings v1`, then `- None` or one entry per recurring failure), ensure clean git status, and mark complete.
