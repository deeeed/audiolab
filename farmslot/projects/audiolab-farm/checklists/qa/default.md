---
platforms: [web, mobile, ios, android]
postRunDebrief: true
---

# Audiolab qa

- [ ] Freeze the reviewed commit range and acceptance criteria.
- [ ] Discover and select recipes for the changed behavior. Read `{{recipe_quality_path}}` and `{{review_quality_path}}` before drafting proof.
- [ ] Run a real in-app smoke and every selected proof. Execute native proof through the gateway project-hook recipe run; pass the task's assigned Metro, watcher and CDP ports to any local helper explicitly. Structured assertion paths start with `$` (`$.pathname`).
- [ ] Validate retained artifacts and write `artifacts/report.md` with coverage gaps and `artifacts/learnings.md` in Learnings v1: first line `# Learnings v1`, then `- None` when there is none, or one entry per failure in this run that is likely to recur: `- <kind>: <one-line lesson>` with two-space-indented fields. Kinds: `add`, `edit` or `retire` for a review rule (`evidence: <repo> <path>:<line>`; `family: <file>.md#<section>`, or `examined: <file>.md#<section>, ...` for an add; `confirmation: run <other run id> <path>:<line>`, `fix <owner/repo#n>` or `none`, where this run's own report or review is `none`), `recipe-broken` or `recipe-missing` for a recipe, `workflow` for a template, tool or setup step. `./mark` validates the format and warns on a malformed file.
