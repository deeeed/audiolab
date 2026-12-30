import type { TinyAsrPcm, TinyAsrPcmFormat } from '../types/interfaces';
import { TinyAsrError } from './errors';

export const TINYASR_SAMPLE_RATE = 16000;

const ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function encodeBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  // Whole groups of 3 bytes per part, so that only the last part has padding.
  const step = 3 * 4096;
  for (let offset = 0; offset < bytes.length; offset += step) {
    const end = Math.min(offset + step, bytes.length);
    let part = '';
    for (let i = offset; i < end; i += 3) {
      const a = bytes[i]!;
      const b = i + 1 < end ? bytes[i + 1]! : 0;
      const c = i + 2 < end ? bytes[i + 2]! : 0;
      part += ALPHABET[a >> 2]! + ALPHABET[((a & 3) << 4) | (b >> 4)]!;
      part += i + 1 < end ? ALPHABET[((b & 15) << 2) | (c >> 6)]! : '=';
      part += i + 2 < end ? ALPHABET[c & 63]! : '=';
    }
    parts.push(part);
  }
  return parts.join('');
}

export function decodeBase64(base64: string): Uint8Array {
  const text = base64.replace(/\s/g, '');
  if (text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) {
    throw new TinyAsrError(
      'INVALID_AUDIO',
      'The PCM data is not valid base64.'
    );
  }
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array((text.length / 4) * 3 - padding);
  let out = 0;
  for (let i = 0; i < text.length; i += 4) {
    let group = 0;
    for (let j = 0; j < 4; j += 1) {
      const char = text[i + j]!;
      group = (group << 6) | (char === '=' ? 0 : ALPHABET.indexOf(char));
    }
    for (let shift = 16; shift >= 0 && out < bytes.length; shift -= 8) {
      bytes[out] = (group >> shift) & 255;
      out += 1;
    }
  }
  return bytes;
}

// `instanceof` fails for arrays from another realm, such as a Jest sandbox or an iframe.
function isTyped(value: unknown, name: string): boolean {
  return Object.prototype.toString.call(value) === `[object ${name}]`;
}

function invalidPcm(): TinyAsrError {
  return new TinyAsrError(
    'INVALID_AUDIO',
    'PCM must be a Float32Array, Int16Array, number[] or { base64, format }.'
  );
}

/** PCM as the native module takes it. Hermes and every supported device are little-endian. */
export function toBase64Pcm(pcm: TinyAsrPcm): {
  base64: string;
  format: TinyAsrPcmFormat;
} {
  if (typeof pcm !== 'object' || pcm === null) throw invalidPcm();
  if ('base64' in pcm) return pcm;
  if (!isTyped(pcm, 'Int16Array') && !isTyped(pcm, 'Float32Array')) {
    if (!Array.isArray(pcm)) throw invalidPcm();
    return toBase64Pcm(Float32Array.from(pcm as readonly number[]));
  }
  const view = pcm as Int16Array | Float32Array;
  return {
    base64: encodeBase64(
      new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
    ),
    format: isTyped(pcm, 'Int16Array') ? 'pcm_s16le' : 'pcm_f32le',
  };
}

function int16ToFloat(samples: Int16Array): Float32Array {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) out[i] = samples[i]! / 32768;
  return out;
}

/** PCM as the WebAssembly engine takes it. The result never shares memory with the input. */
export function toFloat32Pcm(pcm: TinyAsrPcm): Float32Array {
  if (typeof pcm !== 'object' || pcm === null) throw invalidPcm();
  if ('base64' in pcm) {
    const bytes = decodeBase64(pcm.base64);
    const width = pcm.format === 'pcm_s16le' ? 2 : 4;
    if (bytes.length % width !== 0) {
      throw new TinyAsrError(
        'INVALID_AUDIO',
        `${pcm.format} data must be a multiple of ${width} bytes.`
      );
    }
    return width === 2
      ? int16ToFloat(new Int16Array(bytes.buffer))
      : new Float32Array(bytes.buffer);
  }
  if (isTyped(pcm, 'Int16Array')) return int16ToFloat(pcm as Int16Array);
  if (isTyped(pcm, 'Float32Array') || Array.isArray(pcm)) {
    return Float32Array.from(pcm as ArrayLike<number>);
  }
  throw invalidPcm();
}
