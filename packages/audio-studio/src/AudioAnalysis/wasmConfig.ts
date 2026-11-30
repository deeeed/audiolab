// The default CDN URL uses the installed package's own version, read at runtime.
// Bundlers resolve this single static path from build/{cjs,esm}/AudioAnalysis,
// three levels below package.json (src/ is only used by unit tests).
function readPackageVersion(): string {
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return require('../../../package.json').version
    } catch {
        return 'latest'
    }
}
const WASM_VERSION: string = readPackageVersion()

// jsDelivr syncs from npm automatically within ~5 min of publish.
// GitHub release fallback (attach mel-spectrogram.js as a release asset):
//   https://github.com/deeeed/audiolab/releases/download/@siteed/audio-studio@VERSION/mel-spectrogram.js
// To use the fallback: setMelSpectrogramWasmUrl('<url>') before any mel-spectrogram API call.
const DEFAULT_WASM_CDN = `https://cdn.jsdelivr.net/npm/@siteed/audio-studio@${WASM_VERSION}/prebuilt/wasm/mel-spectrogram.js`

let _wasmUrl: string = DEFAULT_WASM_CDN
const _resetListeners: (() => void)[] = []

export function _registerModuleReset(fn: () => void): void {
    _resetListeners.push(fn)
}

export function setMelSpectrogramWasmUrl(url: string): void {
    _wasmUrl = url
    _resetListeners.forEach((fn) => fn())
}

export function getMelSpectrogramWasmUrl(): string {
    return _wasmUrl
}
