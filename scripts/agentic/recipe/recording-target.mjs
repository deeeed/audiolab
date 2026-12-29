import { createAndroidVideoRecorder, createIosSimulatorVideoRecorder } from '@farmslot/adapter-rn';
import { createCdpVideoRecorder } from '@farmslot/recipe-runner';
import { listCdpTargets } from '@farmslot/recipe-runner/runtime/cdp';

export function isPhysicalIOS({ platform, device, iosDevice }) {
  return platform === 'ios' && Boolean(iosDevice || device?.startsWith('device:'));
}

// The bridge prefers CDP_URL, which can name another browser than the assigned port.
function isAssignedBrowser({ cdp, cdpUrl }) {
  if (!cdpUrl) return true;
  const { hostname, port } = new URL(cdpUrl);
  return ['127.0.0.1', 'localhost'].includes(hostname) && port === String(cdp);
}

// Why a run is not recorded by default, or undefined when its assigned target can be.
export function unrecordedReason(target) {
  if (isPhysicalIOS(target)) return 'Physical iOS has no video recorder; the recipe keeps screenshots.';
  if (target.platform === 'web' && !(target.cdp && target.metro)) return 'No CDP_PORT and METRO_PORT are assigned to record; the recipe keeps screenshots.';
  if (target.platform === 'web' && !isAssignedBrowser(target)) return 'CDP_URL names another browser than CDP_PORT; the recipe keeps screenshots.';
  if (target.platform === 'ios' && !target.simulator) return 'No IOS_SIMULATOR is assigned to record; the recipe keeps screenshots.';
  if (target.platform === 'android' && !target.serial) return 'No ADB_SERIAL is assigned to record; the recipe keeps screenshots.';
}

// The bridge labels simulators sim:<name>; simctl takes the bare name.
const simulatorName = ({ simulator, device }) => simulator || device?.replace(/^sim:/i, '');

// Undefined on physical iOS, which has no video recorder.
export function recipeVideoRecorder(target) {
  if (target.platform === 'web') return createCdpVideoRecorder({ cdpPort: Number(target.cdp), urlIncludes: `:${target.metro}` });
  if (target.platform === 'android') return createAndroidVideoRecorder(target.serial);
  if (!isPhysicalIOS(target)) return createIosSimulatorVideoRecorder(simulatorName(target));
}

export async function recordingTarget({ platform, serial, simulator, device, iosDevice, cdp, metro }) {
  if (platform === 'android') {
    if (!serial) throw new Error('Android recording needs the assigned ADB_SERIAL.');
    return { kind: 'android-device', serial };
  }
  if (platform === 'ios') {
    if (isPhysicalIOS({ platform, device, iosDevice })) throw new Error('Physical iOS video capture is not declared; use recording off with a reason.');
    if (!simulator && !device) throw new Error('iOS recording needs the assigned simulator.');
    return { kind: 'simulator', device: simulatorName({ simulator, device }) };
  }
  const pages = (await listCdpTargets('127.0.0.1', Number(cdp))).filter(page => {
    try { return page.type === 'page' && Number(new URL(page.url).port) === Number(metro); }
    catch { return false; }
  });
  if (pages.length !== 1) throw new Error('The selected web target must have exactly one app page.');
  return { kind: 'cdp-page', host: '127.0.0.1', port: Number(cdp), targetId: pages[0].id };
}
