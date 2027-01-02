import { TINYASR_ENGINE_VERSION } from '../version';
import { CATALOG } from './catalog';

/** A file of the official TinyASR release on Hugging Face, packed with gzip. */
export interface TinyAsrModelFile {
  fileName: string;
  url: string;
  packedBytes: number;
  unpackedBytes: number;
  /** SHA-256 of the packed file. */
  sha256: string;
}

/** A recognizer for one or a few languages. */
export interface TinyAsrModelPack extends TinyAsrModelFile {
  id: string;
  /** Codes to pass as the recognition language. */
  languages: readonly string[];
  /**
   * The codes TinyASR recommends this pack for, default variant first. Shorter than `languages` when
   * another pack is better at one of them, and empty for a pack that others replaced.
   */
  offeredLanguages: readonly string[];
  /** The lowest `engineVersion` that can load the pack. */
  minEngineVersion: number;
}

export interface TinyAsrPackOptions {
  /**
   * Leave out packs that need a newer engine. Defaults to the engine of this package. Pass the one
   * from `getEngineInfo()` when JavaScript can be newer than the app's native library, as with
   * over-the-air updates.
   */
  engineVersion?: number;
}

/** A pack and the code to recognize with. */
export interface TinyAsrModelSelection {
  pack: TinyAsrModelPack;
  /** Pass this to `createSession` and the transcribe calls. */
  language: string;
}

const BASE_URL = `https://huggingface.co/TelegramMessenger/TinyASR/resolve/${CATALOG.revision}/models/`;

function toFile(
  file: Omit<TinyAsrModelFile, 'url'>
): Readonly<TinyAsrModelFile> {
  return {
    fileName: file.fileName,
    url: BASE_URL + file.fileName,
    packedBytes: file.packedBytes,
    unpackedBytes: file.unpackedBytes,
    sha256: file.sha256,
  };
}

/** The official recognizers, pinned to one revision. */
export const TINYASR_MODEL_PACKS: readonly TinyAsrModelPack[] =
  CATALOG.packs.map((pack) => ({
    ...toFile(pack),
    id: pack.id,
    languages: pack.languages,
    offeredLanguages: pack.offeredLanguages,
    minEngineVersion: pack.minEngineVersion,
  }));

/** Silero VAD. Every model and language detector needs it. */
export const TINYASR_VAD_FILE = toFile(CATALOG.vad);
/** tinylid, for `loadLanguageDetector`. */
export const TINYASR_LANGUAGE_DETECTOR_FILE = toFile(CATALOG.languageDetector);
/** tinypar, the optional `paragraphModel`. */
export const TINYASR_PARAGRAPH_FILE = toFile(CATALOG.paragraphs);

function normalize(code: string): string {
  return code.toLowerCase().replace(/_/g, '-');
}

function baseOf(code: string): string {
  return normalize(code).split('-', 1)[0]!;
}

/**
 * The recommended pack for a language or locale, by TinyASR's rule: of the packs the engine can load,
 * the newest one offered for the language, and among equals the one with more variants of it.
 *
 * `en`, `en_GB` and `zh-Hant-TW` all work. A variant that no pack knows, such as `en-NZ`, gives the
 * default variant of the language. Null when no pack is offered for the language.
 */
export function selectTinyAsrModelPack(
  language: string,
  { engineVersion = TINYASR_ENGINE_VERSION }: TinyAsrPackOptions = {}
): TinyAsrModelSelection | null {
  const base = baseOf(language);
  let best: { pack: TinyAsrModelPack; codes: string[] } | null = null;
  for (const pack of TINYASR_MODEL_PACKS) {
    if (pack.minEngineVersion > engineVersion) continue;
    const codes = pack.offeredLanguages.filter((code) => baseOf(code) === base);
    if (codes.length === 0) continue;
    const newer = pack.minEngineVersion - (best?.pack.minEngineVersion ?? 0);
    if (
      !best ||
      newer > 0 ||
      (newer === 0 && codes.length > best.codes.length)
    ) {
      best = { pack, codes };
    }
  }
  if (!best) return null;
  // zh-Hant-TW: try the whole code, then without the region.
  for (
    let wanted = normalize(language);
    wanted !== '';
    wanted = wanted.slice(0, Math.max(wanted.lastIndexOf('-'), 0))
  ) {
    const code = best.codes.find(
      (candidate) => normalize(candidate) === wanted
    );
    if (code !== undefined) return { pack: best.pack, language: code };
  }
  return { pack: best.pack, language: best.codes[0]! };
}

/**
 * Every pack that recognizes a language and that the engine can load: the recommended one first, then
 * the others, smallest download first. A plain code such as `uz` also matches variants such as
 * `uz-Cyrl`.
 */
export function findTinyAsrModelPacks(
  language: string,
  { engineVersion = TINYASR_ENGINE_VERSION }: TinyAsrPackOptions = {}
): TinyAsrModelPack[] {
  const wanted = normalize(language);
  const recommended = selectTinyAsrModelPack(language, { engineVersion })?.pack;
  return TINYASR_MODEL_PACKS.filter(
    (pack) =>
      pack.minEngineVersion <= engineVersion &&
      pack.languages.some((code) => {
        const candidate = normalize(code);
        return candidate === wanted || candidate.startsWith(`${wanted}-`);
      })
  ).sort(
    (a, b) =>
      Number(b === recommended) - Number(a === recommended) ||
      a.packedBytes - b.packedBytes
  );
}
