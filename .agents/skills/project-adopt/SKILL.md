---
name: project-adopt
description: Audit, plan, scaffold, and verify Farmslot integration (L0 to L5) for any repository from either the target project or a Farmslot checkout
compatibility: Claude, Codex, Cursor, and Markdown skill runners with repo read/write and shell access
metadata:
  package: '@farmslot/skills'
allowed-tools: Read Write Edit Bash(rg:*) Bash(node:*) Bash(npm:*) Bash(yarn:*) Bash(pnpm:*) Bash(git:*) Bash(farmslot:*) Bash(farmslot-skills:*) Bash(farmslot-agent:*)
---

# Project Adopt (L0 → L5)

Guide any repository from standalone `@farmslot/skills` and repo-doc adoption (L0) to full self-improving Farmslot integration (L5). Works whether this session starts inside the target repository or inside a Farmslot checkout.

## Pragmatic Rule

Always audit first and recommend the **lowest level** that solves the user's current goal. Do not force L5 when L0 or L2 is enough; when the user asks for full Farmslot integration, execute cleanly from the current level up to L5.

## Step 1 — Discover Context & Target Farmslot Instance

1. **Detect workspace role:**
   - Check whether the current working directory is the **target project** or a **Farmslot checkout** (for example, presence of `schemas/project.schema.json`, `projects/`, and `services/gateway/`).
   - If started inside Farmslot, confirm the target project's local path and repository URL before scaffolding.
   - If started inside the target project, inspect it directly before touching any Farmslot pack directory.

2. **Inspect the target repository:**
   - **Project type:** Expo / React Native, Web (Vite, Next.js, SPA), Node / TypeScript library or service, Python, or monorepo.
   - **Package manager & scripts:** detect lockfile (`yarn.lock`, `pnpm-lock.yaml`, `package-lock.json`, `uv.lock`, `pyproject.toml`) and extract existing `test`, `typecheck`, `lint`, `build`, and local CI commands.
   - **Existing agent docs & skills:** check `AGENTS.md`, `CLAUDE.md` (and whether `CLAUDE.md` is already a symlink to `AGENTS.md`), `.agents/skills/`, `.claude/skills/`, `.codex/skills/`, `.cursor/skills/`.
   - **Existing proof surfaces:** unit/integration tests, headless browser / CDP, Expo / iOS simulator / Android ADB, CLI output, screenshots, traces.

3. **Discover available Farmslot instances (required for L1+):**
   - Run the CLI matching your working directory:
     - Inside a **target project**: `farmslot gateway list` (and `farmslot gateway status` when an active profile exists).
     - Inside a **Farmslot source checkout**: `yarn --cwd apps/command-center farmslot gateway list` (and `yarn --cwd apps/command-center farmslot gateway status`) so the workspace checkout CLI is used instead of a potentially older global install.
   - Check `$FARMSLOT_HOME` and common local gateway defaults (`ws://127.0.0.1:7801` or `ws://127.0.0.1:7777`).
   - Confirm with the user **which Farmslot gateway, host machine, and pack directory (`projects/<name>-farm/`)** should own the project pack unless already specified. Never overwrite an existing pack or target an unconfirmed gateway.

## Step 2 — Audit Integration Maturity (L0 → L5)

Score the repository against the canonical Farmslot Maturity Matrix (`L1 Basic` → `L5 Full Loop`, plus `L0` standalone pre-adoption docs/skills) and report current status, concrete gaps, and the recommended target level before making changes:

| Level  | Matrix Label     | Required Artifacts & Capabilities                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------ | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **L0** | **Docs/Skills**  | Standalone pre-farm baseline (also evaluated as the optional `Docs/Skills` check when a local checkout is mounted on the gateway host): `@farmslot/skills` synced via `farmslot-skills sync` (or `--mode copy`), canonical `AGENTS.md`, relative symlink `CLAUDE.md -> AGENTS.md`, and gitignored `.task/` / `temp/tasks/`. No gateway or slots needed.                                                                                            |
| **L1** | **L1 Basic**     | Valid `projects/<name>-farm/project.json`, bound slot in a pool config (`pool/*.json`, using `ssh_user`), working `hooks.setup`, `hooks.preflight`, `hooks.health_check` (plus `hooks.teardown` / `prepare`), and `ci.local_check`.                                                                                                                                                                                                                |
| **L2** | **L2 Recipes**   | `hooks.recipe_action_manifest`, `hooks.recipe_doctor`, `hooks.recipe_run` (or hosted `recipe` provider config) in `project.json`, plus declared recipes (`paths.recipe_dir`, hosted `recipe.libraries`/`recipe.checks`, pack `recipes/*.json`, or `vars.recipe_example*`) with a starter smoke recipe emitting Recipe Protocol v1 evidence (`artifacts/evidence-manifest.json`, `artifacts/recipe-coverage.md`) using slot-isolated ports/devices. |
| **L3** | **L3 Templates** | `execution_templates` catalog (`dev`, `fix-bug`, `qa`, `review-pr`), verified `execution_templates.defaults`, `worker_terminal.requireSignal: true`, `acceptance.require: true` (top-level or per-flow), `./mark` / `farmslot-agent mark` completion flow, and automated review loop (`review`, `publication_review`, optional `static_review`).                                                                                                   |
| **L4** | **L4 Retros**    | Valid `debrief.prompt_file` (for example `templates/debrief.md`, `ask_on_clean: true`, or template `debriefPromptFile`) and `postRunDebrief: true` frontmatter on every non-read-only flow template (`dev`, `fix-bug`, `pr-complete`, `qa`).                                                                                                                                                                                                       |
| **L5** | **L5 Full Loop** | `# Learnings v1` checklist instructions in primary flow templates (`dev`, `fix-bug`, `pr-complete`) and a valid knowledge destination (`vars.knowledge_destination: { repo, path }` or `{ by_domain, default? }`, or domain-scoped `recipe.libraries[].knowledge_path`) for domain antipattern curation via `retro-bulk`.                                                                                                                          |

## Step 3 — Scaffold & Wire

Execute only the levels up to the user's confirmed target level.

### L0 — Standalone Skills & Repo Docs (`Docs/Skills`)

Choose **one** installation mode matching the repository stack (`farmslot-skills` accepts both `--mode copy|link` and `--copy` / `--link`; conflicting mode flags fail fast):

#### Option A — JS/TS repos (`devDependency` + zero-drift symlinks)

- [ ] Install `@farmslot/skills` as a `devDependency` (for example `yarn add -D @farmslot/skills`).
- [ ] Add `package.json` scripts and optional layout config:

```json
{
  "scripts": {
    "skills:sync": "farmslot-skills sync",
    "skills:check": "farmslot-skills check"
  },
  "farmslot": {
    "skills": {
      "layouts": ["agents", "claude"]
    }
  }
}
```

- [ ] Run `farmslot-skills sync` (or `farmslot-skills install --mode link --target . --layouts agents,claude`) to create relative symlinks (for example `.agents/skills/project-adopt -> ../../node_modules/@farmslot/skills/skills/project-adopt`) with zero copy drift on package upgrades.
- [ ] Wire `skills:check` (`farmslot-skills check`) into local CI so broken or missing symlinks fail fast.

#### Option B — Non-Node / zero-`node_modules` repos (copy mode)

- [ ] Copy skills directly without creating a `package.json` or running symlink `sync`:

```bash
npx --package=@farmslot/skills farmslot-skills install --mode copy --target . --layout agents
```

- [ ] Verify copies in CI or after upgrades with:

```bash
npx --package=@farmslot/skills farmslot-skills check --target . --layout agents
```

To refresh copies against a newer `@farmslot/skills` version, re-run `install --mode copy --force` rather than link-mode `sync`.

#### Repo Agent Docs & Task Directory Contract

- [ ] Create or consolidate a single canonical `AGENTS.md` at the target repo root covering architecture, dev/test/lint/typecheck commands, validation rules, and the task-directory contract.
- [ ] Link `CLAUDE.md` to `AGENTS.md` via a relative symlink (`ln -s AGENTS.md CLAUDE.md`) so Claude and Codex/other agents read identical instructions with zero drift.
- [ ] Ensure `.task/` and/or `temp/tasks/` are gitignored and follow the Farmslot task-directory contract (`TASK.md`, `CHECKLIST.md`, `SIGNAL.json`, `inputs/handoff.json`, `inputs/worker-terminal-contract.json`).
- [ ] Document that workers advance and finish tasks exclusively through `{{TASK_DIR}}/mark` / `farmslot-agent mark` (never hand-editing `SIGNAL.json`) and recover after compaction/restarts with the `task-resume` skill.

### L1 — Basic (`L1 Basic`: Pack, Pool Slots & Hooks)

- [ ] Create `projects/<name>-farm/project.json` referencing `schemas/project.schema.json`:
  - Set `name`, `repo_url`, `type`, `default_branch`, and `ci.local_check` (using the repo's real lint/typecheck/test command).
  - Wire `hooks.setup`, `hooks.preflight`, `hooks.health_check`, and `hooks.teardown` using slot template placeholders (`{{repo}}`, `{{port}}`, `{{runtime_dir}}`).
  - Define `prepare.core` and a default `prepare.profiles.<name>` profile that prepares a checkout cleanly without relying on operator-specific shell state.
- [ ] Register at least one slot in the target Farmslot instance's pool configuration (`pool/*.json`, using snake_case `ssh_user`) pointing to a clean checkout/worktree of the target repo.
- [ ] Validate the selected Farmslot instance's pool and project configs: from a Farmslot source checkout (after `yarn install`), run `bash scripts/validate-config.sh <selected-pool-json> <selected-project-json>` (uses Node + Ajv against `schemas/pool.schema.json` and `schemas/project.schema.json`); from inside a target repository, run `farmslot doctor` and `farmslot slot check <slot-id>`.

#### Legacy Repo Changed-File `ci-local.mjs` Wrapper

When adopting a legacy repository that has pre-existing lint, format, or typecheck debt in untouched files, pointing `ci.local_check` at a full-repo lint/typecheck command will fail every worker run on unrelated debt. Instead, add a small changed-file wrapper (for example `scripts/ci-local.mjs`) and wire `ci.local_check` to `node scripts/ci-local.mjs`:

- Compute touched files against `origin/<default_branch>` plus unstaged/untracked working-tree changes (`git diff --name-only --diff-filter=ACMR origin/<default_branch>...HEAD` + `git status --porcelain`).
- Run formatter and linter **only on touched files** (exit `0` cleanly when no matching source files changed).
- Run scoped unit tests for touched packages/modules (or the fast test suite if already green), and keep full typecheck enabled only once baseline passes (or scope it by workspace package).
- Support a `--full` flag for manual debt burn-down and periodic full sweeps without blocking day-to-day Farmslot worker validation.

### L2 — Recipes (`L2 Recipes`: Executable Recipes & Evidence)

- [ ] Add `@farmslot/recipe-runner` and the appropriate adapter (`@farmslot/adapter-web`, `@farmslot/adapter-rn`, or `@farmslot/adapter-node`) when the project does not already have a recipe runner.
- [ ] Wire `hooks.recipe_action_manifest`, `hooks.recipe_doctor`, and `hooks.recipe_run` in `project.json` (or configure a hosted `recipe` provider), and declare recipes via `paths.recipe_dir`, hosted `recipe.libraries` / `recipe.checks`, pack `recipes/*.json`, or `vars.recipe_example*`.
- [ ] Enforce slot-level isolation in `recipe_run` and `prepare` hooks:
  - Web apps: pass slot-scoped `{{port}}` and `{{cdp_port}}`.
  - Expo / React Native apps: pass slot-scoped `{{metro_port}}`, `{{simulator}}`, and `{{adb_serial}}` (isolated simulator/device and Metro port per slot).
- [ ] Add a starter smoke recipe that runs end-to-end without hidden state injection and emits Recipe Protocol v1 evidence (`artifacts/evidence-manifest.json`, `artifacts/recipe-coverage.md`).
- [ ] Keep the built-in `worker_terminal.whenPresent` recipe rule (which already requires `artifacts/recipe-coverage.md`, `artifacts/evidence-manifest.json`, `requireRecipeQuality: true`, and `requireRecipeCoverage: true` whenever `artifacts/recipe.json` is present). If you define an explicit `worker_terminal.whenPresent` array to add project-specific rules, preserve `requireRecipeQuality: true` on the `artifacts/recipe.json` entry so recipe quality gating is not silently dropped:

```json
{
  "worker_terminal": {
    "requireSignal": true,
    "whenPresent": [
      {
        "path": "artifacts/recipe.json",
        "alsoRequire": ["artifacts/recipe-coverage.md", "artifacts/evidence-manifest.json"],
        "requireRecipeQuality": true,
        "requireRecipeCoverage": true
      }
    ]
  }
}
```

#### Minimal Standalone Recipe Protocol v1 Package Contract

A standalone recipe library directory passes `@farmslot/protocol` and `@farmslot/recipe-runner` validation with **0 errors and 0 warnings** when structured with these exact minimal files and fields:

```text
<recipe-library-root>/
├── recipe-library.json
├── manifests/
│   └── action-manifest.json
└── recipes/
    └── web/                    # or shared/ (never duplicate platform in both folder and filename)
        └── smoke.recipe.json
```

1. **`recipe-library.json`** (all keys optional; unknown keys ignored; all declared paths must be relative regular files inside the library root):

```json
{
  "platforms": ["web"],
  "actions": {
    "web": "manifests/action-manifest.json"
  }
}
```

- `platforms`: array of lowercase IDs matching `^[a-z][a-z0-9-]*$` (never `"shared"`; built-ins are `core`, `extension`, `mobile`).
- `actions`: maps a platform ID or `"shared"` to its action manifest JSON path inside the library root.

2. **`manifests/action-manifest.json`** (`additionalProperties: false` on root and action entries):

```json
{
  "$schema": "https://farmslot.io/schemas/action-manifest-v1.schema.json",
  "actions": {
    "command": {
      "description": "Run a shell command in the target checkout.",
      "schema": {
        "type": "object",
        "additionalProperties": false,
        "required": ["cmd"],
        "properties": {
          "cmd": { "type": "string", "description": "Command to execute." }
        }
      },
      "examples": [
        {
          "action": "command",
          "intent": "Run smoke verification command.",
          "cmd": "yarn test --smoke",
          "next": "verify_output"
        }
      ]
    },
    "assert_output": {
      "description": "Assert that a prior command node emitted expected output.",
      "schema": {
        "type": "object",
        "additionalProperties": false,
        "required": ["source", "contains"],
        "properties": {
          "source": { "type": "string", "description": "Command node id to inspect." },
          "contains": { "type": "string", "description": "Literal output substring to require." }
        }
      },
      "examples": [
        {
          "action": "assert_output",
          "intent": "Confirm smoke test output reports a pass.",
          "source": "run_smoke",
          "contains": "pass",
          "next": "done"
        }
      ]
    },
    "end": {
      "description": "Terminate the recipe with a final verdict.",
      "examples": [{ "action": "end", "status": "pass" }]
    }
  }
}
```

- Required root keys: `"$schema"` (exact canonical URL above) and non-empty `"actions"`.
- Each action entry requires `"description"` and non-empty `"examples"` (valid Recipe v1 nodes matching the action and its schema). Every action except `call` and `end` also requires a closed `"schema"` (`"type": "object"`, `"additionalProperties": false`).
- Custom actions must use a lowercase namespaced key (`^[a-z0-9]+(?:[._-][a-z0-9]+)+$`, e.g. `app.seed`) and **must** declare `"execution_capabilities"` (array of unique values from `host-exec`, `host-read-export`, `app-mutation`, `external-mutation`, `arbitrary-code`, or `[]` for read-only actions).

3. **`recipes/web/smoke.recipe.json`** (`additionalProperties: false` at top level):

```json
{
  "$schema": "https://farmslot.io/schemas/recipe-v1.schema.json",
  "title": "Smoke check",
  "description": "Verify the app responds cleanly in an isolated slot.",
  "proofTargets": [
    { "id": "smoke.ready", "claim": "Smoke suite executes and reports passing output." }
  ],
  "workflow": {
    "entry": "run_smoke",
    "nodes": {
      "run_smoke": {
        "action": "command",
        "intent": "Execute the smoke verification command.",
        "cmd": "yarn test --smoke",
        "next": "verify_output"
      },
      "verify_output": {
        "action": "assert_output",
        "intent": "Confirm smoke test output proves the check ran and passed.",
        "source": "run_smoke",
        "contains": "pass",
        "proves": ["smoke.ready"],
        "next": "done"
      },
      "done": {
        "action": "end",
        "status": "pass"
      }
    }
  }
}
```

- Required root keys: `"$schema"` (exact canonical URL above) and `"workflow"` (`entry` + `nodes`).
- Node keys must match `^[A-Za-z0-9_-]+$`, every node must be reachable from `entry` (or `teardown`), and at least one reachable `end` node (`status`: `pass` | `fail` | `unknown`) is required.
- Non-`end` nodes require `action`, `intent` (one plain sentence, keep ≤ 80 chars to avoid `lintIntent` warnings; hard max 120 chars), and either `next` OR both `cases` and `default`.
- Every declared `proofTargets[].id` must be referenced in at least one node's `proves` array (unless `proofMode: "review"` or acting as a `parentId` for child claims).

### L3 — Templates (`L3 Templates`: Execution Templates, Signal & Acceptance Gate)

- [ ] Author flow execution templates (`dev`, `fix-bug`, `qa`, `review-pr`) under `projects/<name>-farm/templates/worker/` (or a configured `execution_templates.sources` flow tree) with numbered `- [ ]` checklists and explicit `./mark complete --mark-last` / `./mark blocked` stop conditions.
- [ ] Configure `execution_templates` and verified `execution_templates.defaults` in `project.json` mapping flows and run modes to template IDs.
- [ ] Enable terminal signaling and structured acceptance gates in `project.json`:

```json
{
  "worker_terminal": {
    "requireSignal": true,
    "flows": {
      "dev": { "acceptance": { "require": true } },
      "fix-bug": { "acceptance": { "require": true } }
    }
  }
}
```

- [ ] Configure automated code review (`review.enabled: true`, runner/model/mode, `publication_review`, and optional `static_review` rule pack).
- [ ] Audit new or updated templates with the `worker-template-quality` skill.

### L4 — Retros (`L4 Retros`: Post-Run Debrief & Retrospectives)

- [ ] Add `projects/<name>-farm/templates/debrief.md` instructing finished workers to explain observations from receipts, surface checklist/tooling/flake friction, and propose minimal workflow edits.
- [ ] Configure `debrief` in `project.json`:

```json
{
  "debrief": {
    "prompt_file": "templates/debrief.md",
    "ask_on_clean": true
  }
}
```

- [ ] Add `postRunDebrief: true` frontmatter to every **non-read-only** execution template (`dev`, `fix-bug`, `pr-complete`, `qa`):

```markdown
---
postRunDebrief: true
---
```

### L5 — Full Loop (`L5 Full Loop`: Learnings v1 & Knowledge Routing)

- [ ] Include a checklist step in primary worker templates (`dev`, `fix-bug`, `pr-complete`) to write `{{TASK_DIR}}/artifacts/learnings.md` in `# Learnings v1` format (`LEARNINGS_V1_FORMAT` in `@farmslot/protocol/contracts/learnings`): first line `# Learnings v1`, then `- None` when nothing recurs, or one `- <kind>: <one-line lesson>` entry per recurring failure with kind-specific two-space-indented fields (`add`: `evidence`, `examined`, `confirmation`; `edit` / `retire`: `evidence`, `family`, `confirmation`; `recipe-broken` / `recipe-missing`: recipe evidence fields; `workflow`: one-line lesson only, no extra fields). `./mark` prints the full format and warns on malformed entries.
- [ ] Configure a knowledge destination in `project.json` — flat `vars.knowledge_destination` for single-domain repos, or `by_domain` / domain-scoped `recipe.libraries[].knowledge_path` for multi-domain monorepos:

```json
{
  "vars": {
    "knowledge_destination": {
      "repo": "<git-url-of-docs-or-rules-repo>",
      "path": "<path/to/antipatterns-or-review-guide.md>"
    }
  }
}
```

For multi-domain monorepos sharing one farm pack, route per domain via `by_domain` (with an optional `default`) or declare `repo` + `knowledge_path` on each domain-scoped `recipe.libraries[]` entry (precedence: `by_domain[domain]` > scoped `recipe.libraries[]` > `default`/flat > unscoped `recipe.libraries[]`; unmapped domains without a default are held rather than leaked):

```json
{
  "vars": {
    "knowledge_destination": {
      "by_domain": {
        "payments": { "repo": "<git-url-of-payments-rules>", "path": "review/antipatterns.md" },
        "checkout": { "repo": "<git-url-of-checkout-rules>", "path": "review/antipatterns.md" }
      },
      "default": { "repo": "<git-url-of-shared-rules>", "path": "review/antipatterns.md" }
    }
  },
  "recipe": {
    "libraries": [
      {
        "name": "payments",
        "source": "./libraries/payments",
        "owner": "payments-team",
        "domains": ["payments"],
        "repo": "<git-url-of-payments-rules>",
        "knowledge_path": "review/antipatterns.md"
      }
    ]
  }
}
```

- [ ] Use the `retro-bulk` skill periodically to curate accumulated retrospectives into canonical rules and resolve decisions cleanly.

## Step 4 — Live Proof

Run the checks matching the target level (use `yarn --cwd apps/command-center farmslot ...` when running from inside a Farmslot source checkout) and record actual command results before reporting completion:

1. **L0 — Skills & repo docs integrity (`Docs/Skills`):**
   ```bash
   # devDependency / symlink install:
   farmslot-skills check --target <project-dir>
   # or copy-only install:
   npx --package=@farmslot/skills farmslot-skills check --target <project-dir> --layout agents
   readlink <project-dir>/CLAUDE.md   # must resolve to AGENTS.md
   ```
   Confirm task directories (`.task/` or `temp/tasks/`) are gitignored.
2. **L1 — Basic pack, pool, and slot wiring (`L1 Basic`):**
   ```bash
   # From a Farmslot source checkout (after yarn install):
   bash scripts/validate-config.sh <selected-pool-json> <selected-project-json>
   # From either the target repository or Farmslot checkout:
   farmslot doctor
   farmslot slot check <slot-id>
   ```
   Also run the repo's configured `ci.local_check` command once to confirm clean baseline parity.
3. **L2 — Recipe readiness & smoke proof (`L2 Recipes`):**
   ```bash
   farmslot recipe project-hook run recipe_doctor --project <name>-farm --slot <slot-id>
   ```
   Execute the starter smoke recipe and verify `artifacts/evidence-manifest.json` and `artifacts/recipe-coverage.md` are produced without errors.
4. **L3 — Execution templates & gates (`L3 Templates`):**
   ```bash
   farmslot execution-template lint <templates-dir>
   # or standalone via @farmslot/agent-runtime (runs lintExecutionTemplates):
   farmslot-agent execution-template lint <templates-dir>
   farmslot dispatch preview --project <name>-farm --flow-type dev --ticket <sample-ticket>
   ```
   Confirm zero template lint errors, clean dispatch preview against the chosen gateway, `worker_terminal.requireSignal: true`, and `acceptance.require: true`.
5. **L4–L5 — Retros & full learnings loop (`L4 Retros` / `L5 Full Loop`):**
   Confirm `debrief.prompt_file` resolves cleanly, `postRunDebrief: true` is parsed on all non-read-only templates, `# Learnings v1` instructions appear in primary flow templates, and `vars.knowledge_destination` is valid — then verify the project's live score in the Maturity Matrix (`farmslot project maturity` / Command Center Fleet Maturity view).

## Hard Rules

- Never embed personal tokens, secrets, private hostnames, or machine-specific absolute paths in `project.json`, templates, or repo docs.
- Never require a project to replace its existing test stack before proving its first useful recipe.
- Never silently overwrite non-symlink skill directories, active `project.json` files, or an unconfirmed Farmslot gateway profile.
- Always distinguish verified live-proof results from unrun checks in your final summary.
