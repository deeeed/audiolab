---
platforms: [web, mobile, ios, android]
postRunDebrief: true
---

# Audiolab dev

- [ ] Record the acceptance criteria and inspect the affected app.
- [ ] Choose existing recipes or compose a focused proof.
- [ ] Make the smallest change and add regression tests.
- [ ] Run the app recipe and validate its artifact package. Follow "Clean Start and Error Loop" in `{{recipe_quality_path}}`. The proof this task claims is the attempt selected in `artifacts/latest-valid-recipe-run.json`.
- [ ] Write artifacts/pr-description.md with evidence and remaining limits.
- [ ] Changed-file CI [DETERMINISTIC: ci.local_check] - call this step through `./mark N`; the engine runs the frozen command. Read failures and fix them; do not launch validation commands.
- [ ] Write `artifacts/learnings.md` in Learnings v1: first line `# Learnings v1`, then `- None` when nothing is likely to recur, or one `- <kind>: <one-line lesson>` entry per recurring failure followed by its required `<field>: <value>` lines, indented two spaces. Kinds and required fields: `add` (`evidence`, `examined`, `confirmation`) for a check no review rule covers; `edit` or `retire` (`evidence`, `family`, `confirmation`) for a review rule that misfired or should go; `recipe-broken` (`recipe: <recipe file>#<node id>`, `failed: artifacts/<path>[:<line>]`); `recipe-missing` (`criterion`, `searched`, one line each); `workflow` (no fields) for a template, tool or setup step. Field formats: `evidence: <repo> <path>:<line>`; `family` or `examined: <rules file>.md#<section>`; `confirmation: fix <owner/repo#n>`, `none`, or another task's record as `run <other run id> <path>[:<line>]` (this task's own report or review is `none`). `./mark` warns on a malformed file and then prints the full format.
