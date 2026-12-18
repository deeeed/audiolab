---
platforms: [web, mobile, ios, android]
postRunDebrief: true
---

# Audiolab pr-complete

- [ ] Inspect review findings and the current PR head.
- [ ] Fix accepted findings and add regression tests.
- [ ] Re-run affected recipes and retain evidence. The proof this task claims is the attempt selected in `artifacts/latest-valid-recipe-run.json`.
- [ ] Write artifacts/pr-description.md for the same PR.
- [ ] Changed-file CI [DETERMINISTIC: ci.local_check] - call this step through `./mark N`; the engine runs the frozen command. Read failures and fix them; do not launch validation commands.
- [ ] Write `artifacts/learnings.md` in Learnings v1: first line `# Learnings v1`, then `- None` when there is none, or one entry per failure in this run that is likely to recur: `- <kind>: <one-line lesson>` with two-space-indented fields. Kinds: `add`, `edit` or `retire` for a review rule (`evidence: <repo> <path>:<line>`; `family: <file>.md#<section>`, or `examined: <file>.md#<section>, ...` for an add; `confirmation: run <other run id> <path>:<line>`, `fix <owner/repo#n>` or `none`, where this run's own report or review is `none`), `recipe-broken` or `recipe-missing` for a recipe, `workflow` for a template, tool or setup step. `./mark` validates the format and warns on a malformed file.
