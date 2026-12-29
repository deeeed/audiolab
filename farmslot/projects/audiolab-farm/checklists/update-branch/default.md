---
platforms: [web, mobile, ios, android]
---

# Audiolab update-branch

- [ ] Check current branch status and the existing PR.
- [ ] Merge the default branch without discarding local work.
- [ ] Resolve conflicts and add regression tests. If the update touched app behavior and a task recipe covers it, rerun that recipe and follow "Clean Start and Error Loop" in `{{recipe_quality_path}}`. Claim that rerun as proof only when `artifacts/latest-valid-recipe-run.json` selects it. If no rerun was needed, claim no recipe proof, since an attempt from before the update does not count. Say so in the report and write `artifacts/no-rerun.json` with `{"decision": "no-rerun", "reason": "<why>"}`.
- [ ] Write artifacts/report.md with the result.
- [ ] Changed-file CI [DETERMINISTIC: ci.local_check] - call this step through `./mark N`; the engine runs the frozen command. Read failures and fix them; do not launch validation commands.

## Completion

When every row is done, finish with `./mark complete --mark-last`. Append `--no-review` only when you changed no source code yourself: the merge had no conflicts, or only trivial ones (lockfile, version bumps, generated files), and needed no fixes afterwards.
