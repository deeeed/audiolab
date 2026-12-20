#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preserveRecipeManifest } from './preserve-recipe-manifest.mjs';

const repo = path.resolve(process.argv[2]);
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
// A checkout moves a submodule's pin but not its files. Update only submodules that are already
// checked out: most slots use prebuilt binaries and need no native sources.
const declared = existsSync(path.join(repo, '.gitmodules'))
  ? spawnSync('git', ['config', '-f', '.gitmodules', '--get-regexp', String.raw`^submodule\..*\.path$`], { cwd: repo, encoding: 'utf8' }).stdout
  : '';
const submodules = declared.split('\n').map((line) => line.slice(line.indexOf(' ') + 1))
  .filter((file) => file && existsSync(path.join(repo, file, '.git')));

process.exitCode = preserveRecipeManifest(repo, () => {
  for (const [command, args, cwd] of [
    ...(submodules.length
      ? [['git', ['submodule', 'update', '--init', '--checkout', '--depth', '1', '--', ...submodules], repo]]
      : []),
    ['yarn', ['install', '--immutable'], repo],
    ['yarn', ['build:deps'], path.join(repo, 'apps/playground')],
    ['bash', [path.join(scriptDir, 'prepare-web.sh'), repo], repo],
  ]) {
    const result = spawnSync(command, args, { cwd, stdio: 'inherit', env: {
      ...process.env, COREPACK_ENABLE_DOWNLOAD_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1',
    } });
    if (result.error) throw result.error;
    if (result.status !== 0) return result.status ?? 1;
  }

  return 0;
});
