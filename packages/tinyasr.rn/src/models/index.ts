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

/**
 * The packs that recognize a language, smallest download first. A plain code such as `uz` also
 * matches variants such as `uz-Cyrl`.
 */
export function findTinyAsrModelPacks(language: string): TinyAsrModelPack[] {
  const wanted = normalize(language);
  return TINYASR_MODEL_PACKS.filter((pack) =>
    pack.languages.some((code) => {
      const candidate = normalize(code);
      return candidate === wanted || candidate.startsWith(`${wanted}-`);
    })
  ).sort((a, b) => a.packedBytes - b.packedBytes);
}
