# Audiolab recipe quality

- Discover supported actions and existing recipes from the reviewed checkout with `yarn recipe list --json`, `yarn recipe describe <id> --json`, and `yarn recipe actions <term> --json`; do not invent actions or assertions.
- Use the Recipe v1 `$schema`, `description`, `workflow.entry` and `workflow.nodes` envelope used by the source recipes. Give executable nodes an `intent` describing the user-visible result.
- Use the gateway project-hook recipe run for native checks: it selects the assigned device and ports. It is not bound to the task, so take phone proof as described under Physical Phone Runs. Pass assigned Metro, watcher and CDP ports explicitly to local helpers.
- Structured assertion paths start with `$`, for example `$.pathname`. Assert the user-visible result of each action, not merely command success.
- A step that presses a button must fail if the press fails. The wait after it must only observe the result, never start the work itself.
- Establish and assert deterministic start state. Restore any persisted state the recipe changes during teardown.
- Retain the recipe, summary, trace and artifact manifest under this task's artifacts directory. Evidence must come from this run and reviewed checkout; preserve failed runs and never cite them as passing proof.
- Visual proof shows the intended target after a bounded wait and includes the recipe HUD when supported. Record unsupported or opaque targets explicitly. Before/after evidence uses separate captures for each claim.

## Clean Start and Error Loop

A recipe run exists to surface errors so they get fixed. A passing run with a red banner on screen is not a pass.

Before every recorded run:

1. Close the app, then start native logs and any recording, so startup errors are captured.
2. Launch it as a new process, on the same device the recipe will use. LogBox keeps errors from the previous run until the app restarts.
3. Open the start screen and check that it shows no LogBox banner, red screen or error toast. If a fresh launch shows one, that is a finding: analyze it before running.

If `inputs/worker-terminal-contract.json` has `proofMeasurement: true`, the task is a proof-only eval, and `TASK.md` decides what to run and when to complete. From the list below, do only steps 1 and 2. Report each error with its cause if the captures, trace and logs you already have show it, or as unknown.

After every run, passed or failed:

1. Collect the errors: failed steps, JS `console.error` and LogBox entries, native errors, and anything red on screen.
2. Open every screenshot and look through each recording. Check that it shows what its caption says. The only error allowed on it is one the recipe planned and checked, at the step that caused it.
3. Find the cause of each error and sort it:
   - **Caused by this change:** fix it.
   - **Recipe or test fault:** fix the recipe.
   - **Planned by a failure test:** list its exact message in the recipe. Dismiss the banner only after checking that message.
   - **There before this change:** show it on the base branch and report it. Do not fix it silently. Run the base check outside the task, so it cannot replace the selected proof in `artifacts/latest-valid-recipe-run.json`.
4. After a fix, start again from a clean launch, in a new artifacts folder such as `recipe-runs/final-2`. The runner rejects a folder that already holds an attempt, and the failed one stays as evidence. Repeat until no unexplained error is left.
5. Claim a run as proof only if it also passed this check: its captures are clean as in step 2, every other error is sorted, and none comes from this change or the recipe. The runner selects any run whose steps passed, so a run that fails this check stays selected until a clean run replaces it. Rerun until one does. If you cannot get a clean run and the task needs proof, do not complete it: write the errors, their causes and the capture paths in `artifacts/report.md`, then run `./mark blocked --reason "<why>"` from the task directory. Ordinary QA works the same way: it cannot complete with a failing case. In PR review, an error caused by the change is your result, not a blocker: report it as a finding and finish the task.

For a baseline run that reproduces a bug, use the same clean start and open every capture. The errors of that bug are the evidence: record them and do not fix them before the baseline is saved.

Never hide errors with `LogBox.ignoreLogs`, by disabling LogBox, or by cropping or retaking a screenshot. List every error and its cause in the report.

When reviewing or doing QA on someone else's change, do not fix the app or its recipes; edit only your own recipes under the task directory. Errors the change causes are findings, and so are faults in recipes it adds or edits. Planned errors, faults in your own recipe and problems already on the base branch go in the validation notes.

## Physical Phone Runs

- **iPhone screenshots** need `.agent/tools/ios`, which a slot prepared for a simulator does not have. Install it from the checkout root with `PLATFORM=ios IOS_DEVICE_UDID=<udid> bash scripts/agentic/lib/run-farm-hook.sh "${AUDIOLAB_FARM_ROOT:?}/projects/audiolab-farm/scripts/deps.sh" "$PWD"`. The shell needs `AUDIOLAB_FARM_ROOT`, `AUDIOLAB_NODE_BIN` and `AUDIOLAB_PYTHON_BIN` from this node's pool settings; without them the command stops and names what is missing.
- **iPhone connection:** the bridge rejects the phone unless it knows its Metro `reactNative.logicalDeviceId`. Gateway runs take it from the slot's `ios_inspector_id`; if that is missing or stale, ask the operator to set it, because the hook overwrites `IOS_CDP_DEVICE_ID`. For a local run, set `IOS_CDP_DEVICE_ID` yourself, next to `IOS_DEVICE_UDID`.
- **Video:** `scripts/agentic/recipe/README.md` in the checkout says which targets `yarn recipe run` records and what it needs. Check the recording status in the attempt's `acceptance-status.json`: `complete` means it has video, and `not-required` is normal for a recipe without UI steps or a physical iPhone. If the task needs iPhone video and allows footage made outside the runner, record beside the run and say so in the report.
- **Physical iPhone:** it has no recorder. Run UI recipes there with `yarn recipe run`, without recording options. They record `not-required`, which meets the publish gate's recording rule.
- **Visual claims on an iPhone:** a `visual` or `mixed` claim is judged from a screenshot. It blocks publishing until a person, or the pipeline's visual review where that is on, confirms it in Farmslot. The claim needs a passing assertion on the running app, not only on a file or log, that lists it, as in `"proves": ["played"]`, and a `ui.screenshot` node that shows the result, with `"ac": "played"`. Write the id out, not as a template, save a PNG, JPEG or WebP, and leave out `role` or write `after`. The gateway needs `@farmslot/recipe-runner` 0.54.0 or newer to accept the claim.
- **Proof from a local phone run:** use `yarn recipe run` from a slot that has the phone assigned, with `RECIPE_TASK_DIR` set as `TASK.md` says, `--platform` and `--device` for that phone, `ADB_SERIAL` set for Android, and `--artifacts-dir` with a new directory under this task's `artifacts/recipe-runs/` each time. Do not use the project hook for proof, on one phone or two: it is not bound to the task, so its attempt cannot be selected. When one attempt is enough for a task on both phones, run the iPhone first and Android last, so the selected attempt has video. Before you finish, check that `artifacts/latest-valid-recipe-run.json` selects the attempt you mean, and that its recording is `complete`, or `not-required` where the **Video** rule allows it.
- **Older checkouts:** the iPhone and proof rules above need a recipe README that says iPhone UI runs record `not-required`. A task that changes code updates its branch from `main` first. If `main` does not say so either, or for QA and review of a fixed revision, keep the revision: take Android proof with a task-bound `farmslot recipe run`, which records on any checkout. Check the recipe with `--plan --proof` first: the newer runner rejects older recipes that prove a claim only with `app.status`. If it does, run a copy under the task directory with an assertion on the running app added, and say so in the report. Use iPhone runs only as smoke checks, with `yarn recipe run <recipe> --platform ios --device <phone> --record-video off --recording-reason "<why>"` and an `--artifacts-dir` outside `artifacts/recipe-runs/`, and report the missing iPhone proof. If the task requires an iPhone case, Android does not replace it: report that as a blocker. If the revision is too old for these commands, follow its own recipe README and report which proof is missing.
- **Speed:** recording slows speech generation, on an iPhone by about half. The hook has no option to turn recording off, so measure speed with `yarn recipe run <recipe> --app <app> --platform <platform> --device <device> --artifacts-dir <dir> --record-video off --recording-reason "<why>"`. Use a directory outside `artifacts/recipe-runs/`, so a benchmark cannot replace the proof. Compare revisions on the same phone.
- **Load:** do not run builds or checks on the Mac during a phone run. They delay screenshots until the moment they should show has passed.
- **Long runs:** start them in their own `tmux` session and poll the log. A run started from a command with a time limit is killed with it, even under `nohup`. For `farmslot recipe project-hook run`, also pass `--timeout-ms` with more than the run needs, because the hook stops after 60 seconds by default.
- **Comparing with `main`:** use a slot whose checkout is on `main`, restart its Metro if the checkout changed, install the app built from it, and launch that app against the slot's own Metro URL before the run. Otherwise the comparison mixes revisions: an app already installed from the branch still runs its native code, and an app connected to the branch's Metro loads its JavaScript.
