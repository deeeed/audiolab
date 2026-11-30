// Native stub: web runs the WASM build in a worker; native platforms call
// AudioStudioModule.extractLibrosaFeatures (same C++ core).
import type {
    LibrosaWebRequest,
    LibrosaWebResult,
} from './librosaFeaturesWasm.web'

export async function computeLibrosaFeaturesWeb(
    _request: LibrosaWebRequest,
    _transfer: boolean
): Promise<LibrosaWebResult> {
    throw new Error('Web librosa feature extraction is not available on native')
}
