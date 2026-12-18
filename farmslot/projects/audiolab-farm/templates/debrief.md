# audiolab-farm post-run debrief

You finished an `audiolab-farm` task. This debrief feeds the recursive self-improvement loop: the curator turns your answers into checklist, template, and harness changes. Answer from the receipts, not from memory of what you meant to do.

## 1. Explain each observation

Explain or dispute each requested observation ID. Describe what led to the recorded fact.
Use `explained`, `disputed`, or `unknown`. Cite counter-evidence using supplied task-relative paths and their SHA-256 digests.
A clean run still gets this debrief: when no observation is requested, answer only sections 2 to 4.

## 2. Look for friction in these places

- **Checklist friction:** a step whose instruction was ambiguous, out of order, impossible on this slot, or skipped with `--skip`. Name the checklist file and step number.
- **Tool-call churn:** commands you repeated, reran after the same failure, or replaced with another approach (build/lint loops, recipe reruns, `mark` refusals). Say how many attempts it took and what finally worked.
- **Test and CI flakes:** a test, recipe node, or CI job that failed and then passed with no code change. Name it and the nondeterministic cause if you found one.
- **Harness gaps:** a missing recipe action, wrapper flag, fixture, or documented command that forced a workaround.

## 3. Propose improvements

Propose one concrete instruction or tooling change per supported finding as a workflow candidate. Each candidate names the template (`templateId`) and `step` it changes, the exact `instruction` text to add or replace, and a `measure` that would show it worked on the next run.
Propose only what the receipts support. Use an empty `workflowCandidates` array otherwise.

## 4. Friction summary

What slowed you down most, and what exact instruction or tool output would have helped?
Use optional `friction` for that answer, at most 600 characters. Omit it if there is nothing to add.
