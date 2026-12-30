import type { TinyAsrAudioSource } from '../types/interfaces';
import { TinyAsrError } from '../utils/errors';
import { TINYASR_SAMPLE_RATE } from '../utils/pcm';

async function readBytes(source: TinyAsrAudioSource): Promise<ArrayBuffer> {
  if (typeof source !== 'string') {
    // Response copies, so decoding does not detach the caller's buffer.
    return new Response(source as BodyInit).arrayBuffer();
  }
  let response: Response;
  try {
    response = await fetch(source);
  } catch (error) {
    throw new TinyAsrError(
      'AUDIO_NOT_FOUND',
      `Cannot download audio from ${source}: ${(error as Error).message}`
    );
  }
  if (!response.ok) {
    throw new TinyAsrError(
      'AUDIO_NOT_FOUND',
      `Cannot download audio from ${source}: HTTP ${response.status}`
    );
  }
  return response.arrayBuffer();
}

/** Decodes audio in any format the browser knows to mono 16 kHz samples. */
export async function decodeAudio(
  source: TinyAsrAudioSource
): Promise<Float32Array> {
  const bytes = await readBytes(source);
  let audio: AudioBuffer;
  try {
    // decodeAudioData resamples to the rate of its context.
    audio = await new OfflineAudioContext(
      1,
      1,
      TINYASR_SAMPLE_RATE
    ).decodeAudioData(bytes);
  } catch (error) {
    throw new TinyAsrError(
      'UNSUPPORTED_AUDIO',
      `The browser cannot decode this audio: ${(error as Error).message}`
    );
  }
  const mono = new Float32Array(audio.length);
  for (let channel = 0; channel < audio.numberOfChannels; channel += 1) {
    const samples = audio.getChannelData(channel);
    for (let i = 0; i < mono.length; i += 1) {
      mono[i]! += samples[i]! / audio.numberOfChannels;
    }
  }
  return mono;
}
