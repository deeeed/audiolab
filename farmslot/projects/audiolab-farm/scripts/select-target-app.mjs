#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PLAYGROUND_APP = 'apps/playground';
const SHERPA_APP = 'apps/sherpa-voice';
const ALLOWED_APPS = new Set([PLAYGROUND_APP, SHERPA_APP, 'apps/minimal']);

const SHERPA_PATH_PREFIXES = ['apps/sherpa-voice/', 'packages/sherpa-onnx.rn/'];
const PLAYGROUND_PATH_PREFIXES = [
  'apps/playground/',
  'packages/audio-studio/',
  'packages/expo-audio-stream/',
  'packages/audio-ui/',
  'packages/moonshine.rn/',
  'packages/audiolab/',
];

const SHERPA_TEXT_RE = /\b(?:sherpa-voice|sherpa-onnx(?:\.rn)?)\b/iu;
const PLAYGROUND_TEXT_RE =
  /\b(?:audio-studio|expo-audio-stream|audio-ui|moonshine(?:\.rn)?|playground|all packages)\b/iu;

function appPathIfPresent(repoPath, relativeApp) {
  const normalized = relativeApp.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
  if (!ALLOWED_APPS.has(normalized)) return null;
  const full = path.join(repoPath, normalized);
  return existsSync(full) ? full : null;
}

function classifyPaths(paths) {
  let sawSherpa = false;
  let sawPlayground = false;
  for (const rawPath of paths) {
    const file = rawPath.replace(/\\/gu, '/').replace(/^\.\//u, '');
    if (!file) continue;
    if (SHERPA_PATH_PREFIXES.some((prefix) => file.startsWith(prefix))) {
      sawSherpa = true;
      continue;
    }
    if (
      PLAYGROUND_PATH_PREFIXES.some((prefix) => file.startsWith(prefix)) ||
      file.startsWith('packages/')
    ) {
      sawPlayground = true;
    }
  }
  if (sawPlayground && !sawSherpa) return PLAYGROUND_APP;
  if (sawSherpa && !sawPlayground) return SHERPA_APP;
  if (sawPlayground && sawSherpa) return 'both';
  return null;
}

function gitChangedPaths(repoPath) {
  const collected = new Set();
  const runGit = (args) => {
    const result = spawnSync('git', ['-C', repoPath, ...args], { encoding: 'utf8' });
    return result.status === 0 ? result.stdout : '';
  };

  // Detect branch commits relative to default base ref when available.
  for (const ref of ['origin/main', 'main', 'origin/master', 'master']) {
    const verify = spawnSync('git', ['-C', repoPath, 'rev-parse', '--verify', '--quiet', ref], {
      encoding: 'utf8',
    });
    if (verify.status !== 0) continue;
    const base = runGit(['merge-base', 'HEAD', ref]).trim();
    if (!base) break;
    for (const line of runGit(['diff', '--name-only', `${base}...HEAD`]).split('\n')) {
      const trimmed = line.trim();
      if (trimmed) collected.add(trimmed);
    }
    break;
  }

  // Include staged, unstaged, and untracked workspace paths.
  for (const line of runGit(['status', '--porcelain=v1', '--untracked-files=all']).split('\n')) {
    if (line.length < 4) continue;
    let entry = line.slice(3).trim();
    const arrow = entry.indexOf(' -> ');
    if (arrow >= 0) entry = entry.slice(arrow + 4).trim();
    if (entry.startsWith('"') && entry.endsWith('"')) entry = entry.slice(1, -1);
    if (entry) collected.add(entry);
  }

  return [...collected];
}

function classifyPackageHint(value) {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (ALLOWED_APPS.has(trimmed)) return trimmed;
  const fromPath = classifyPaths([trimmed.endsWith('/') ? trimmed : `${trimmed}/`]);
  if (fromPath === PLAYGROUND_APP || fromPath === SHERPA_APP) return fromPath;
  const hasSherpa = SHERPA_TEXT_RE.test(trimmed);
  const hasPlayground = PLAYGROUND_TEXT_RE.test(trimmed);
  if (hasPlayground && !hasSherpa) return PLAYGROUND_APP;
  if (hasSherpa && !hasPlayground) return SHERPA_APP;
  if (hasPlayground && hasSherpa) return PLAYGROUND_APP;
  return null;
}

function classifyTaskHandoff(repoPath, env) {
  const configured = env.RECIPE_TASK_DIR || env.FARMSLOT_TASK_DIR;
  if (!configured) return null;
  const taskDir = path.isAbsolute(configured) ? configured : path.resolve(repoPath, configured);
  const handoffPath = path.join(taskDir, 'inputs', 'handoff.json');
  if (!existsSync(handoffPath)) return null;
  let handoff;
  try {
    handoff = JSON.parse(readFileSync(handoffPath, 'utf8'));
  } catch {
    return null;
  }
  const task = handoff && typeof handoff.task === 'object' && handoff.task ? handoff.task : {};
  const explicitTarget =
    typeof task.targetPackage === 'string'
      ? task.targetPackage
      : Array.isArray(task.packages)
        ? task.packages.filter((item) => typeof item === 'string').join(' ')
        : '';
  const fromExplicit = classifyPackageHint(explicitTarget);
  if (fromExplicit) return fromExplicit;

  const textParts = [
    typeof handoff.title === 'string' ? handoff.title : '',
    typeof handoff.branch === 'string' ? handoff.branch : '',
    typeof task.title === 'string' ? task.title : '',
    typeof task.body === 'string' ? task.body : '',
    typeof task.description === 'string' ? task.description : '',
  ].filter(Boolean);
  if (textParts.length === 0) return null;
  const text = textParts.join('\n');
  const hasSherpa = SHERPA_TEXT_RE.test(text);
  const hasPlayground = PLAYGROUND_TEXT_RE.test(text);
  if (hasPlayground) return PLAYGROUND_APP;
  if (hasSherpa) return SHERPA_APP;
  return null;
}

function fallbackRuntimeConfig(repoPath, env) {
  const runtimeConfig = path.join(repoPath, 'scripts/agentic/lib/runtime-config.cjs');
  if (existsSync(runtimeConfig)) {
    const result = spawnSync(process.execPath, [runtimeConfig, 'app-root', repoPath], {
      encoding: 'utf8',
      env,
    });
    const output = result.status === 0 ? result.stdout.trim() : '';
    if (output && existsSync(output)) return output;
  }
  return path.join(repoPath, PLAYGROUND_APP);
}

/**
 * Select the Metro/runtime app root for an audiolab task checkout from the task's
 * target package and changed workspace paths rather than a stale dispatch domain.
 */
export function selectTargetApp(rawRepoPath, env = process.env) {
  const resolved = path.resolve(rawRepoPath);
  const repoPath = existsSync(resolved) ? realpathSync(resolved) : resolved;

  if (env.AUDIOLAB_TARGET_APP) {
    const explicit = appPathIfPresent(repoPath, env.AUDIOLAB_TARGET_APP);
    if (explicit) return explicit;
  }

  if (env.AUDIOLAB_TARGET_PACKAGE) {
    const fromPackage = classifyPackageHint(env.AUDIOLAB_TARGET_PACKAGE);
    const resolvedApp = fromPackage ? appPathIfPresent(repoPath, fromPackage) : null;
    if (resolvedApp) return resolvedApp;
  }

  const changed = gitChangedPaths(repoPath);
  const pathChoice = classifyPaths(changed);
  if (pathChoice === PLAYGROUND_APP || pathChoice === SHERPA_APP) {
    const resolvedApp = appPathIfPresent(repoPath, pathChoice);
    if (resolvedApp) return resolvedApp;
  }

  const handoffChoice = classifyTaskHandoff(repoPath, env);
  if (handoffChoice) {
    const resolvedApp = appPathIfPresent(repoPath, handoffChoice);
    if (resolvedApp) return resolvedApp;
  }

  if (pathChoice === 'both') {
    const playground = appPathIfPresent(repoPath, PLAYGROUND_APP);
    if (playground) return playground;
  }

  return fallbackRuntimeConfig(repoPath, env);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repoArg = process.argv[2];
  if (!repoArg) {
    console.error('Usage: select-target-app.mjs <repo-path>');
    process.exit(1);
  }
  process.stdout.write(`${selectTargetApp(repoArg)}\n`);
}
