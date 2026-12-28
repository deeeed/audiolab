# Address review findings

Use the task's active checklist marker for progress. Fix only the reported cause; leave unrelated changes alone.

## Checklist

- [ ] Read TASK.md, the named review feedback and relevant source. Explain any rejected finding with evidence.
- [ ] Apply the smallest accepted fixes and write regression tests for changed behavior.
- [ ] Changed-file CI [DETERMINISTIC: ci.local_check]. Call this step through `{{TASK_DIR}}/mark 3`; the engine runs the frozen command and retains a receipt. Read failures, fix them and repeat the mark. Do not launch validation commands yourself.
- [ ] If proven app behavior changed, rerun its affected hosted recipe and retain the new attempt's evidence. The proof this task claims is the attempt selected in `artifacts/latest-valid-recipe-run.json`. Follow "Clean Start and Error Loop" in `{{recipe_quality_path}}`: relaunch the app and check for a clean screen before the run, then open every capture, find the cause of each error, handle it as listed there and rerun from a clean launch into a new artifacts folder after a fix. Inspect recorded results and media.
- [ ] Update `artifacts/report.md` with each finding, fix and retained receipt/evidence. Refresh `artifacts/pr-description.md` when behavior or tests changed.
- [ ] Commit intentional changes locally. The gateway owns publication after operator approval.
- [ ] Complete through `{{TASK_DIR}}/mark complete --mark-last`, or write the no-change report and mark no-change when every finding was rejected.
