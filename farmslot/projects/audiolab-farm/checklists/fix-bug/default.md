---
platforms: [web, mobile, ios, android]
postRunDebrief: true
---

# Audiolab fix-bug

- [ ] Reproduce the bug in the selected app and retain baseline evidence.
- [ ] Fix its cause with the smallest change.
- [ ] Run the same proof after the fix and validate its artifact package. The proof this task claims is the after-fix attempt selected in `artifacts/latest-valid-recipe-run.json`. To publish baseline captures, declare them as before evidence in the optional `artifacts/evidence-manifest.json`.
- [ ] Write artifacts/pr-description.md with the cause, evidence and validation.
- [ ] Changed-file CI [DETERMINISTIC: ci.local_check] - call this step through `./mark N`; the engine runs the frozen command. Read failures and fix them; do not launch validation commands.
- [ ] Write `artifacts/learnings.md` in Learnings v1: first line `# Learnings v1`, then `- None` when there is none, or one entry per failure in this run that is likely to recur: `- <kind>: <one-line lesson>` with two-space-indented fields. Kinds: `add`, `edit` or `retire` for a review rule (`evidence: <repo> <path>:<line>`; `family: <file>.md#<section>`, or `examined: <file>.md#<section>, ...` for an add; `confirmation: run <other run id> <path>:<line>`, `fix <owner/repo#n>` or `none`, where this run's own report or review is `none`), `recipe-broken` or `recipe-missing` for a recipe, `workflow` for a template, tool or setup step. `./mark` validates the format and warns on a malformed file.
