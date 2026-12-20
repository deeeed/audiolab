import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { selectTargetApp } from '../scripts/select-target-app.mjs';

const runtimeScript = fileURLToPath(new URL('../scripts/runtime.sh', import.meta.url));
const envScript = fileURLToPath(new URL('../scripts/env.sh', import.meta.url));
// env.sh looks up missing credentials in launchctl, tmux and the Keychain. Set all three so it never does.
const hookEnv = {
  ...process.env,
  AUDIOLAB_NODE_BIN: path.dirname(process.execPath),
  AUDIOLAB_NPM_TOKEN: 'fixture',
  EAS_PROJECT_ID: 'fixture',
  APPLE_TEAM_ID: 'fixture',
};

function git(repo, args) {
  const result = spawnSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function createRepoFixture(t, { defaultRuntimeApp = 'apps/sherpa-voice' } = {}) {
  const rawRoot = mkdtempSync(path.join(tmpdir(), 'audiolab-metro-'));
  t.after(() => rmSync(rawRoot, { recursive: true, force: true }));
  const root = realpathSync(rawRoot);

  for (const dir of [
    'apps/playground/scripts/agentic',
    'apps/sherpa-voice/scripts/agentic',
    'packages/audio-studio/src',
    'packages/sherpa-onnx.rn/src',
    'scripts/agentic/lib',
  ]) {
    mkdirSync(path.join(root, dir), { recursive: true });
  }
  writeFileSync(path.join(root, 'packages/audio-studio/src/index.ts'), 'export const v = 1;\n');
  writeFileSync(path.join(root, 'packages/sherpa-onnx.rn/src/index.ts'), 'export const s = 1;\n');
  writeFileSync(
    path.join(root, 'scripts/agentic/lib/runtime-config.cjs'),
    `const path = require('node:path');\nprocess.stdout.write(path.join(process.argv[3], ${JSON.stringify(defaultRuntimeApp)}) + '\\n');\n`,
  );

  git(root, ['init', '-b', 'main']);
  git(root, ['add', '.']);
  git(root, ['commit', '-m', 'init']);
  return root;
}

test('audio-studio workspace changes select apps/playground even when runtime-config defaults to sherpa-voice', (t) => {
  const repo = createRepoFixture(t, { defaultRuntimeApp: 'apps/sherpa-voice' });
  writeFileSync(path.join(repo, 'packages/audio-studio/src/index.ts'), 'export const v = 2;\n');

  const selected = selectTargetApp(repo, {
    FARMSLOT_DOMAIN: 'sherpa',
    APP_DIR: 'apps/sherpa-voice',
  });
  assert.equal(selected, path.join(repo, 'apps/playground'));
});

test('sherpa-onnx.rn workspace changes select apps/sherpa-voice', (t) => {
  const repo = createRepoFixture(t, { defaultRuntimeApp: 'apps/playground' });
  writeFileSync(path.join(repo, 'packages/sherpa-onnx.rn/src/index.ts'), 'export const s = 2;\n');

  const selected = selectTargetApp(repo, {});
  assert.equal(selected, path.join(repo, 'apps/sherpa-voice'));
});

test('branch commits relative to main select target app even with a clean working tree', (t) => {
  const repo = createRepoFixture(t, { defaultRuntimeApp: 'apps/sherpa-voice' });
  git(repo, ['checkout', '-b', 'fix/529-audio-studio-notification']);
  writeFileSync(path.join(repo, 'packages/audio-studio/src/index.ts'), 'export const v = 3;\n');
  git(repo, ['add', 'packages/audio-studio/src/index.ts']);
  git(repo, ['commit', '-m', 'fix notification']);

  assert.equal(selectTargetApp(repo, {}), path.join(repo, 'apps/playground'));
});

test('monorepo-wide changes touching both audio-studio and sherpa-onnx.rn default to apps/playground', (t) => {
  const repo = createRepoFixture(t, { defaultRuntimeApp: 'apps/sherpa-voice' });
  writeFileSync(path.join(repo, 'packages/audio-studio/src/index.ts'), 'export const v = 4;\n');
  writeFileSync(path.join(repo, 'packages/sherpa-onnx.rn/src/index.ts'), 'export const s = 4;\n');

  assert.equal(selectTargetApp(repo, {}), path.join(repo, 'apps/playground'));
});

test('clean checkout falls back to task handoff metadata to choose apps/playground vs apps/sherpa-voice', (t) => {
  const repo = createRepoFixture(t, { defaultRuntimeApp: 'apps/sherpa-voice' });
  const taskDir = path.join(repo, 'temp/task-1');
  mkdirSync(path.join(taskDir, 'inputs'), { recursive: true });
  writeFileSync(
    path.join(taskDir, 'inputs/handoff.json'),
    JSON.stringify({
      title: 'Fix audio-studio Android notification waveform',
      task: { title: 'packages/audio-studio recording notification' },
    }),
  );

  assert.equal(
    selectTargetApp(repo, { RECIPE_TASK_DIR: taskDir }),
    path.join(repo, 'apps/playground'),
  );

  writeFileSync(
    path.join(taskDir, 'inputs/handoff.json'),
    JSON.stringify({
      title: 'Update sherpa-onnx.rn to v2.0.2',
      task: { title: 'sherpa-voice ASR model loading' },
    }),
  );
  assert.equal(
    selectTargetApp(repo, { RECIPE_TASK_DIR: taskDir }),
    path.join(repo, 'apps/sherpa-voice'),
  );
});

test('runtime.sh metro stops a prior sherpa-voice Metro on the slot port and starts playground Metro', async (t) => {
  const repo = createRepoFixture(t, { defaultRuntimeApp: 'apps/sherpa-voice' });
  writeFileSync(path.join(repo, 'packages/audio-studio/src/index.ts'), 'export const v = 5;\n');

  // Find a free ephemeral port for this real TCP listener test.
  const port = await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.listen(0, '127.0.0.1', () => {
      const addr = probe.address();
      const chosen = typeof addr === 'object' && addr ? addr.port : 0;
      probe.close(() => resolve(chosen));
    });
    probe.on('error', reject);
  });

  // Start a real TCP listener simulating a prior sherpa-voice Metro on the slot port.
  const readyFile = path.join(repo, 'sherpa-metro.ready');
  const stopLog = path.join(repo, 'sherpa-stopped.log');
  const startLog = path.join(repo, 'playground-started.log');
  const sherpaServer = spawn(
    process.execPath,
    [
      '-e',
      `const net=require('node:net'),fs=require('node:fs');const s=net.createServer();s.listen(Number(process.argv[1]),'127.0.0.1',()=>fs.writeFileSync(process.argv[2],String(process.pid)));process.on('SIGTERM',()=>process.exit(0));`,
      String(port),
      readyFile,
    ],
    { stdio: 'ignore' },
  );
  t.after(() => {
    if (sherpaServer.exitCode === null) sherpaServer.kill('SIGKILL');
  });
  const deadline = Date.now() + 3_000;
  while (!existsSync(readyFile)) {
    if (Date.now() > deadline) throw new Error('sherpa Metro fixture did not listen in time');
    await new Promise((r) => setTimeout(r, 20));
  }

  mkdirSync(path.join(repo, '.agent'), { recursive: true });
  writeFileSync(
    path.join(repo, `.agent/metro-app-root-${port}`),
    `${path.join(repo, 'apps/sherpa-voice')}\n`,
  );
  writeFileSync(
    path.join(repo, 'apps/sherpa-voice/scripts/agentic/stop-metro.sh'),
    `#!/bin/bash\nprintf 'stopped %s\\n' "$PWD" > ${JSON.stringify(stopLog)}\nkill ${sherpaServer.pid} 2>/dev/null || true\n`,
    { mode: 0o755 },
  );
  writeFileSync(
    path.join(repo, 'apps/playground/scripts/agentic/start-metro.sh'),
    `#!/bin/bash\nprintf '%s:%s\\n' "$PWD" "$METRO_PORT" > ${JSON.stringify(startLog)}\n`,
    { mode: 0o755 },
  );

  const result = spawnSync('bash', [runtimeScript, 'metro', repo, String(port)], {
    encoding: 'utf8',
    env: hookEnv,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(stopLog), true, 'prior sherpa-voice Metro stop hook must run');
  assert.equal(
    readFileSync(startLog, 'utf8').trim(),
    `${path.join(repo, 'apps/playground')}:${port}`,
  );
  assert.equal(
    readFileSync(path.join(repo, `.agent/metro-app-root-${port}`), 'utf8').trim(),
    path.join(repo, 'apps/playground'),
  );
  // Ensure env.sh also exposes audiolab_app_root resolving to apps/playground.
  const envCheck = spawnSync(
    'bash',
    ['-c', 'set -eu; source "$1"; audiolab_app_root "$2"', '_', envScript, repo],
    {
      encoding: 'utf8',
      env: hookEnv,
    },
  );
  assert.equal(envCheck.status, 0, envCheck.stderr);
  assert.equal(envCheck.stdout.trim(), path.join(repo, 'apps/playground'));
});
