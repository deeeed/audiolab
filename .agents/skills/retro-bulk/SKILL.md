---
name: retro-bulk
description: Bulk-curate pending Farmslot retrospectives into project learnings and resolve retrospective decisions in one pass
compatibility: Claude, Codex, Cursor, and Markdown skill runners with shell access
metadata:
  package: '@farmslot/skills'
allowed-tools: Read Write Edit Bash(rg:*) Bash(node:*) Bash(git:*) Bash(farmslot:*)
---

# Retro Bulk

Pending retrospectives accumulate as unresolved `decisions[]` entries with `type: "retrospective"` and no `resolvedAt` timestamp (`!decision.resolvedAt` — absent or `null`). Resolving them one by one in the UI works for single high-signal runs, where `accept` runs per-run analysis, but does not scale when 5+ retrospectives queue up across related runs.

This skill runs a **3-pass bulk workflow**: **Extract → Curate → Resolve**.

## When to Use

- Five or more retrospective decisions are pending.
- Multiple runs in the same project or flow share a recurring lesson that should be consolidated once instead of duplicated per run.
- You want to review a sprint or weekly batch of runs and feed verified lessons back into rules and templates.

**Skip when:**

- A single high-signal retrospective is pending — use the normal single-run `accept` flow.
- You only want to inspect runs offline without resolving them (Pass 1 and Pass 2 work offline; Pass 3 requires a reachable gateway).

## Pass 1 — Extract (Read-Only)

Gather all unresolved retrospective decisions from the target Farmslot instance without mutating state:

1. Query pending runs/decisions via `farmslot` CLI or inspect local run records under `$FARMSLOT_HOME` (read-only).
2. Group unresolved `type: "retrospective"` decisions by **project** and **flow**.
3. For each retrospective, capture:
   - `runId`, `decisionId`, and a deterministic hash of the decision payload (to detect edits before Pass 3)
   - PR/branch references and run outcome
   - structured review triage items (real findings vs noise)
   - full `artifacts/learnings.md` (`# Learnings v1` entries) when readable; explicitly flag truncated excerpts
4. Treat zero recorded review triage items as **"no triage recorded"**, never as **"clean"** — inspect findings and learnings separately.

## Pass 2 — Curate (Human-in-the-Loop)

Pass 2 is **never fully automated**. Review the extracted digest with the operator and decide what actually earns a permanent change:

1. **Apply the curation bar:**
   - Keep a lesson only when run receipts confirm a real failure that cost time or quality, is likely to recur, and changes what a worker, reviewer, or harness should do.
   - Drop unverified worker claims and clean runs with no actionable friction.
2. **Route each kept lesson to its canonical destination:**
   - **Domain review / antipattern rules:** update the project's configured `vars.knowledge_destination` (`{ repo, path }` or `{ by_domain, default? }`), domain-scoped `recipe.libraries[].knowledge_path`, or review rule file — prefer refining an existing rule over adding a duplicate.
   - **Workflow / checklist improvements:** make minimal, surgical edits to the affected template under `projects/<name>/templates/worker/` (for example adding one concrete checklist bullet instead of rewriting a section) and cite the motivating `runId`s.
   - **Project learnings log:** record curated cross-run summaries in `projects/<name>/learnings/LEARNINGS.md` only with operator review — **never auto-append** raw run dumps to `LEARNINGS.md`.
3. **Prepare a closeout plan:**
   - Map each audited `{ runId, decisionId, decisionHash }` to its recorded destination (canonical rule ID, template diff, `LEARNINGS.md` section, or explicit `no-change` / `dismiss` rationale).

## Pass 3 — Resolve (Gateway RPC)

Resolve each audited retrospective decision over the Farmslot gateway using `run.resolveDecision`:

- **Default (`batch-extracted`):** records `resolvedAction: "batch-extracted"` on the retrospective decision, skips redundant per-run LLM analysis, and clears the retro inbox cleanly.
- **Fallback (`dismiss`):** use for discarded items or older gateways that do not yet support `batch-extracted`.

```bash
farmslot --json rpc run.resolveDecision '{
  "runId": "<run-id>",
  "decisionId": "<decision-id>",
  "actionId": "batch-extracted",
  "reason": "<curated destination or summary>"
}'
```

Before sending each resolution:

1. Verify the gateway is reachable (`farmslot gateway status`).
2. Verify the run is no longer active and the decision is still unresolved (`!decision.resolvedAt`) with the same payload hash observed during Pass 1; skip and report any decision that changed.

After the gateway confirms the write (returned response records the resolved decision):

3. Append a receipt entry (timestamp, `runId`, `decisionId`, `actionId`, `destination`, `reason`) to an append-only audit log so future audits can trace resolved retrospectives back to the rules or template edits they produced. Never write a resolved receipt before the RPC succeeds.

## Feedback Ledger Awareness

When retrospectives include deduplicated PR feedback candidates, Farmslot tracks consumed candidates in `$FARMSLOT_HOME/state/feedback-ledger.json` so already-landed rules are not re-proposed on future scans. After landing curated domain rules, record the consumed feedback candidates (or trigger the canonical-library confirmation flow in Command Center) so the feedback loop stays closed.

## Invariants

- Pass 1 is strictly read-only.
- Pass 2 requires explicit human curation; never auto-append to `LEARNINGS.md` or silently modify rule libraries.
- Pass 3 refuses to resolve active runs, changed decision hashes, or uncurated decisions without an explicit closeout plan.
- Always prefer `actionId: "batch-extracted"` for curated bulk passes; use `actionId: "dismiss"` only for discarded items or legacy gateway fallback.
