---
name: worker-template-quality
description: Review Farmslot worker and execution prompt templates using deterministic contract linting plus a structured quality rubric
compatibility: Claude, Codex, Cursor, and Markdown skill runners with repo read and shell access
metadata:
  package: '@farmslot/skills'
allowed-tools: Read Bash(rg:*) Bash(node:*) Bash(farmslot:*) Bash(farmslot-agent:*)
---

# Worker Template Quality

Authoring review for Farmslot worker and execution prompt templates (`projects/<name>/templates/worker/*.md` or flow-tree execution templates).

This skill is an **authoring-time review tool** — it does not replace runtime completion enforcement (`./mark`, `farmslot-agent`, task artifact contracts, or the gateway monitor).

## When to Use

- Adding or editing a flow template (`dev.md`, `fix-bug.md`, `qa.md`, `review-pr.md`, `pr-complete.md`, `ci-fix.md`)
- Onboarding a new project pack with custom worker prompts
- Aligning checklists, `# Learnings v1` instructions, or `postRunDebrief` across project packs
- Reviewing a PR that modifies worker or execution templates

## Step 1 — Deterministic Lint (Required First)

Run the deterministic template linter before doing heuristic review:

```bash
# Via Farmslot CLI
farmslot execution-template lint <templates-dir-or-file>

# Or standalone via @farmslot/agent-runtime
farmslot-agent execution-template lint <templates-dir-or-file>
```

When working inside a Farmslot checkout that also provides a pack-level worker contract checker, run it as well:

```bash
node scripts/quality/check-worker-template-contract.mjs <project-dir-or-template>
```

Deterministic checks are split across two layers:

- **Standalone template lint (`farmslot execution-template lint` / `farmslot-agent execution-template lint`):** verifies parseable frontmatter, known template metadata keys and flow types, and valid `##` sections and `- [ ]` checkbox syntax. It does **not** validate `postRunDebrief` / debrief fields (which are enforced by gateway template snapshot validation), checklist step numbering, or terminal `./mark` / artifact contracts.
- **Pack contract check (`scripts/quality/check-worker-template-contract.mjs`, available inside a Farmslot checkout):** verifies checklist step numbering, `{{TASK_DIR}}` placeholder syntax, terminal `./mark` / `farmslot-agent mark` instructions, required flow artifacts (`artifacts/learnings.md`, flow reports), and `project.json` `worker_terminal.flows` overrides.

**Fix deterministic lint failures before heuristic review.** Never hand-wave contract errors. When running outside a Farmslot checkout where `check-worker-template-contract.mjs` is unavailable, report the standalone lint result explicitly and verify checklist numbering, `postRunDebrief` / debrief frontmatter, and terminal `./mark` + artifact contracts separately in Step 2 (marking pack-level deterministic contract checks as **not run** rather than claiming a full deterministic contract `PASS`).

## Step 2 — Heuristic Review Rubric

Read the target template(s) and, when available, sibling templates in the same pack for consistency. Evaluate against this rubric:

| Area                | Good                                                                                                                                                         | Flag                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| **Succinctness**    | Each checklist row is one observable action; no paragraph-length bullets                                                                                     | Duplicate validation blocks or repeated restatements of the same gate                                    |
| **Contradictions**  | Push/no-push, exit vs stay-alive, autonomous vs interactive rules agree throughout                                                                           | "Never push" next to "push origin", or conflicting publication ownership rules                           |
| **Checklist flow**  | Ordered cleanly: context → implementation → validation → artifacts → terminal signal                                                                         | Signaling before writing artifacts, or validating after commit without stating why                       |
| **Stop conditions** | Clear rules for `./mark blocked`, `no-change`, or stopping without signal                                                                                    | Vague "if stuck, stop" with no `./mark blocked` or artifact guidance                                     |
| **Format**          | Explicit `{{TASK_DIR}}` mark header, clear task metadata, numbered `- [ ]` rows                                                                              | Free-form prose without checkboxes on terminal flows, or broken placeholders                             |
| **Finish contract** | `# Learnings v1` step + required flow report + `./mark complete --mark-last` (and `postRunDebrief: true` on non-read-only templates when debrief is enabled) | Hand-writing `SIGNAL.json`, omitting learnings write step, or treating learnings only as read-only input |
| **Recipe sections** | References project action manifests and explicit proof/recording gates                                                                                       | Fake proof, hidden state injection, or unconditional skip clauses                                        |
| **Cross-template**  | Consistent mark header, publication rules, and learnings contract across flows in the same pack                                                              | One template allows `gh pr create` while sibling templates delegate publish to gateway                   |

### Severity Levels

Rank findings in strict order:

1. **Blocking** — causes runtime contract failure, wrong publication/exit behavior, or worker confusion at the terminal signal step.
2. **Should-fix** — ambiguous, verbose, or inconsistent across sibling templates; likely to waste turns or trigger avoidable errors.
3. **Nit** — wording, ordering polish, or minor cross-reference improvements.

Do **not** fail a template based on learnings bullet count — require only that a `# Learnings v1` write step exists and matches the flow contract.

## Required Output Format

Always return these sections in order:

1. **Deterministic lint** — exact command(s) run, `PASS` or `FAIL`, and verbatim errors on `FAIL`
2. **Verdict** — `PASS`, `PASS_WITH_NITS`, or `ISSUES`
3. **Blocking**
4. **Should-fix**
5. **Nits**
6. **Suggested edits** — concrete checklist line or section deltas (top 3 highest-impact edits first)

## Actionability & Scope Rules

- Every heuristic finding must include a concrete edit (add step N, move learnings before signal, remove duplicate gate, align publication rule with `dev.md`).
- Do **not** auto-edit template files unless the user explicitly asks.
- Out of scope: enforcing quality inside gateway dispatch/monitor, replacing `./mark` at runtime, grading live runs (use retrospectives), or reviewing recipe graphs (use `recipe-quality`).
