import { selectIOSDevice } from '../lib/ios-devices.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import runtimeConfig from '../lib/runtime-config.cjs';
const { appRootFor } = runtimeConfig;
export { appRootFor };

import { recordingTarget, recipeVideoRecorder, unrecordedReason, unsupportedReason } from './recording-target.mjs';
import { createRecipeRunner } from '@farmslot/recipe-runner';
import { createAdapters, createBridge, readRecentMetroLog, readRecentLog, getQueryCatalogue, validateQueryCatalogue } from './adapters.mjs';

export const libraryRoot = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(libraryRoot, '../../..');
export const manifest = JSON.parse(await fs.readFile(path.join(libraryRoot, 'action-manifest.json'), 'utf8'));
export const actionNames = Object.keys(manifest.actions);
export const library = `audiolab=${libraryRoot}`;
const provenance = { kind: 'operator', trust: 'trusted', name: 'audiolab' };
const apps = { playground: 'playground', sherpa: 'sherpa-voice' };
export function recipeApp(name) {
  const domain = name?.replace(/^audiolab\./, '').split('.')[0];
  return apps[domain];
}
export function appDomain(app) {
  const domain = Object.keys(apps).find(key => apps[key] === app);
  if (!domain) throw new Error(`Unknown app: ${app}`);
  return domain;
}
export function createAudiolabManifest(app) {
  appDomain(app);
  validateQueryCatalogue(app);
  const probe = manifest.actions['audiolab.query'];
  return { ...manifest, actions: { ...manifest.actions, 'audiolab.query': {
    ...probe, schema: { ...probe.schema, properties: { ...probe.schema.properties,
      ref: { ...probe.schema.properties.ref, enum: Object.keys(getQueryCatalogue(app)) },
    } }, examples: probe.examples.map(example => ({ ...example, ref: 'route' })),
  } } };
}
// The product checkout each attempt ran against, in the shape the shared recipe CLI writes
// (recipe-cli run-report indexProductProvenanceArtifact). Publication accepts evidence from a
// second attempt (the other platform of a two-platform proof) only with this file; run.mjs
// drives the runner directly, so the host records it (run 1ad82ba1).
export function checkoutState(projectRoot) {
  const git = args => execFileSync('git', args, { cwd: projectRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); // NOSONAR: read-only git queries on the operator's own checkout, resolved from PATH like the shared recipe CLI's provenance writer.
  try {
    return { gitRef: git(['rev-parse', 'HEAD']), branch: git(['branch', '--show-current']) || 'detached',
      dirty: git(['status', '--porcelain', '--untracked-files=normal']).length > 0 };
  } catch {
    // A non-Git checkout keeps explicit unknown provenance.
    return { gitRef: 'unknown', branch: 'unknown', dirty: true };
  }
}

// `before` is the checkout when the request was built: a checkout that was dirty then, or
// whose HEAD moved during the run, is recorded dirty even if it is clean at closeout.
export async function recordProductProvenance(context, projectRoot, adapter, before) {
  const now = checkoutState(projectRoot);
  const dirty = now.dirty || !before || before.dirty || before.gitRef !== now.gitRef;
  const provenance = { schemaVersion: 1, adapter, repository: path.basename(path.resolve(projectRoot)), git_ref: now.gitRef, branch: now.branch, dirty };
  await fs.writeFile(path.join(context.artifactsDir, 'product-provenance.json'), `${JSON.stringify(provenance, null, 2)}\n`);
  context.register({ path: 'product-provenance.json', type: 'json', label: 'Product checkout provenance', category: 'system',
    metadata: { adapter, git_ref: now.gitRef, branch: now.branch, dirty } });
}

// The name the bridge gives the assigned device, and how many running devices share it.
// IOS_SIMULATOR may be a name or a UDID.
async function assignedDevice({ platform, serial, simulator }, execute) {
  const run = async (command, ...argv) => (await execute(command, argv, { timeout: 10000 })).stdout.trim();
  if (platform === 'ios') {
    const simulators = Object.values(JSON.parse(await run('xcrun', 'simctl', 'list', 'devices', '-j')).devices).flat();
    const name = simulators.find(entry => entry.udid === simulator)?.name ?? simulator;
    return { name, count: simulators.filter(entry => entry.name.toLowerCase() === name.toLowerCase() && entry.state === 'Booted').length };
  }
  const label = async id => {
    const [model, release, sdk] = await Promise.all(['ro.product.model', 'ro.build.version.release', 'ro.build.version.sdk'].map(prop => run('adb', '-s', id, 'shell', 'getprop', prop)));
    return `${model} - ${release} - API ${sdk}`;
  };
  const serials = [...(await run('adb', 'devices')).matchAll(/^(\S+)\tdevice$/gm)].map(match => match[1]);
  const names = await Promise.all(serials.map(label));
  const name = await label(serial);
  return { name, count: names.filter(other => other === name).length };
}

// The bridge runs the recipe on the first live device whose name contains --device, while the
// recorder films the assigned serial or simulator: refuse to record unless they are the same one.
// On web the bridge reads its browser from the connection file, the recorder from CDP_PORT.
export async function assertRecordsRecipeDevice({ platform, device, serial, simulator, cdp, cdpUrl }, { devices, browserPort, execute = promisify(execFile) }) {
  if (platform === 'web') {
    if (cdpUrl) throw new Error('Recording films the browser on CDP_PORT, but CDP_URL selects the one the recipe runs in.');
    const port = await browserPort();
    if (Number(port) !== Number(cdp)) throw new Error(`Recording is assigned to CDP port ${cdp}, but the recipe runs in the browser on port ${port}.`);
    return;
  }
  if (platform === 'ios' && !simulator) return;
  const { name: assigned, count } = await assignedDevice({ platform, serial, simulator }, execute);
  if (count > 1) throw new Error(`${count} running devices are named ${assigned}, so the recording could show the wrong one. Disconnect the others.`);
  const bare = name => name.replace(/^sim:/i, '').toLowerCase();
  const selected = (await devices()).filter(live => live.platform === platform && live.name.toLowerCase().includes((device ?? assigned).toLowerCase())).map(live => live.name);
  if (selected.length !== 1 || bare(selected[0]) !== bare(assigned)) throw new Error(`Recording is assigned to ${assigned}, but --device ${device} selects ${selected.join(', ') || 'no live device'}.`);
}

export function createAudiolabHost({ app, platform, device, projectRoot = repoRoot, noHud = false, updateBaselines = false }) {
  const appRoot = appRootFor(projectRoot, app);
  const scopedManifest = createAudiolabManifest(app);
  const recordingInput = { platform, device, serial: process.env.ADB_SERIAL, simulator: process.env.IOS_SIMULATOR, iosDevice: process.env.IOS_DEVICE_UDID,
    cdp: process.env.CDP_PORT, cdpUrl: process.env.CDP_URL, metro: process.env.METRO_PORT || process.env.WATCHER_PORT };
  const runner = createRecipeRunner({ actionManifest: scopedManifest,
    adapters: createAdapters({ app, appRoot, platform, device, actions: actionNames, updateBaselines }),
    defaultSource: provenance, hud: noHud ? false : { enabled: true },
    recording: { unsupportedReason: unsupportedReason(recordingInput), videoRecorder: recipeVideoRecorder(recordingInput), targetProvider: { resolveRecordingTarget: async () => {
      await assertRecordsRecipeDevice(recordingInput, {
        devices: () => matrixDevices(appRoot),
        browserPort: async () => JSON.parse(await fs.readFile(path.join(appRoot, '.agent/web-browser.json'), 'utf8')).cdpPort,
      });
      return recordingTarget(recordingInput);
    } } },
    runner: { source: 'audiolab', git_ref: 'checkout', name: 'audiolab-recipe' },
  });
  return { runner, appRoot,
    request(input) {
      const before = checkoutState(projectRoot);
      // The runner records UI recipes by default; a target that cannot be recorded keeps screenshots.
      const recordingReason = unrecordedReason(recordingInput);
      return { ...(recordingReason ? { recordVideo: 'off', recordingReason } : {}),
        ...input, projectRoot, adapter: platform,
        librarySources: [{ name: 'audiolab', root: libraryRoot, provenance }],
        async finalizeArtifacts(context) {
          await input.finalizeArtifacts?.(context);
          await recordProductProvenance(context, projectRoot, platform, before);
        },
      };
    },
  };
}
export async function resolveDevice({ platform, device, simulator, serial, iosDevice }, execute = promisify(execFile)) {
  if (device) return device;
  if (platform === 'web') return 'web';
  if (platform === 'ios') {
    if (!iosDevice) return simulator;
    const physical = selectIOSDevice({ udid: iosDevice });
    return `device:${physical.name}`;
  }
  if (platform === 'android' && serial) {
    const { stdout } = await execute('adb', ['-s', serial, 'shell', 'getprop', 'ro.product.model']);
    return stdout.trim();
  }
}

export async function matrixDevices(appRoot) {
  const bridge = createBridge({ appRoot });
  const result = await bridge(['list-devices']);
  return result.devices ?? [];
}
export function selectMatrixDevice(platform, devices, preferred) {
  const candidates = devices.filter(device => device.platform === platform);
  return candidates.find(device => device.name === preferred)
    ?? candidates.find(device => device.targetType === (platform === 'ios' ? 'simulator' : 'emulator'))
    ?? candidates[0];
}

export async function captureFailureDiagnostics({ appRoot, device, platform, artifactsDir }) {
  const bridge = createBridge({ appRoot, device, platform });
  const report = {};
  for (const [name, command] of [['route', 'get-route'], ['state', 'get-state']]) {
    try { report[name] = await bridge([command], 5000); }
    catch (error) { report[name] = { error: error.message }; }
  }
  const entries = [];
  async function retain(file, contents, type) {
    const destination = path.join(artifactsDir, file);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, contents);
    entries.push({ path: file, type, category: 'diagnostic' });
  }
  try {
    const shot = await bridge(['screenshot', 'failure'], 10000);
    if (shot.screenshot) {
      await retain('diagnostics/failure.png', await fs.readFile(shot.screenshot), 'screenshot');
    }
  } catch (error) { report.screenshot = { error: error.message }; }
  for (const [name, contents] of [
    ['metro.log', await readRecentMetroLog(appRoot).catch(() => '')],
    ['web-browser.log', await readRecentLog(path.join(appRoot, '.agent/web-browser.log')).catch(() => '')],
  ]) {
    if (contents) await retain(`diagnostics/${name}`, contents, 'log');
  }
  await retain('diagnostics/state.json', JSON.stringify(report, null, 2) + '\n', 'json');
  const manifestPath = path.join(artifactsDir, 'artifact-manifest.json');
  const artifacts = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  artifacts.artifacts.push(...entries);
  await fs.writeFile(manifestPath, JSON.stringify(artifacts, null, 2) + '\n');
}
