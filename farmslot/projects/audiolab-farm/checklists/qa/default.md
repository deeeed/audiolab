---
platforms: [web, mobile, ios, android]
postRunDebrief: true
---

# Audiolab qa

- [ ] Freeze the reviewed commit range and acceptance criteria.
- [ ] Discover and select recipes for the changed behavior. Read `{{recipe_quality_path}}` and `{{review_quality_path}}` before drafting proof.
- [ ] Run a real in-app smoke and every selected proof. Follow "Clean Start and Error Loop" in `{{recipe_quality_path}}`. Run native checks through the gateway project-hook recipe run, and phone checks and proof as that file's "Physical Phone Runs" says; pass the task's assigned Metro, watcher and CDP ports to any local helper explicitly. Structured assertion paths start with `$` (`$.pathname`).
- [ ] Validate retained artifacts and write `artifacts/report.md` with coverage gaps and `artifacts/learnings.md` in Learnings v1: first line `# Learnings v1`, then `- None` when nothing is likely to recur, or one `- <kind>: <one-line lesson>` entry per recurring failure followed by its required `<field>: <value>` lines, indented two spaces. Kinds and required fields: `add` (`evidence`, `examined`, `confirmation`) for a check no review rule covers; `edit` or `retire` (`evidence`, `family`, `confirmation`) for a review rule that misfired or should go; `recipe-broken` (`recipe: <recipe file>#<node id>`, `failed: artifacts/<path>[:<line>]`); `recipe-missing` (`criterion`, `searched`, one line each); `workflow` (no fields) for a template, tool or setup step. Field formats: `evidence: <repo> <path>:<line>`; `family` or `examined: <rules file>.md#<section>`; `confirmation: fix <owner/repo#n>`, `none`, or another task's record as `run <other run id> <path>[:<line>]` (this task's own report or review is `none`). `./mark` warns on a malformed file and then prints the full format.
