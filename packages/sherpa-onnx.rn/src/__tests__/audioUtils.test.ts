import {
  decodeWav,
  fetchAndDecodeAudio,
  playAudioSamples,
  stopAudioPlayback,
} from '../web/audioUtils';

/** A mono 16-bit WAV with the given chunks after the format. */
function wav(...chunks: Array<{ tag: string; data: number[]; size?: number }>): ArrayBuffer {
  const bytes: number[] = [];
  const text = (value: string) => bytes.push(...[...value].map((c) => c.charCodeAt(0)));
  const u32 = (value: number) => bytes.push(...[0, 8, 16, 24].map((shift) => (value >>> shift) & 255));
  text('RIFF'); u32(0); text('WAVEfmt '); u32(16);
  bytes.push(1, 0, 1, 0); u32(16000); u32(32000); bytes.push(2, 0, 16, 0);
  for (const { tag, data, size } of chunks) {
    text(tag); u32(size ?? data.length); bytes.push(...data);
    if (data.length % 2) bytes.push(0);
  }
  return new Uint8Array(bytes).buffer;
}

const HALF = [0, 0x40]; // 0.5

describe('decodeWav', () => {
  it('leaves out the chunks around the audio', () => {
    const decoded = decodeWav(
      wav({ tag: 'LIST', data: [1, 2, 3] }, { tag: 'data', data: [...HALF, ...HALF] }, { tag: 'LIST', data: [9, 9, 9, 9] })
    );
    expect(Array.from(decoded!.samples)).toEqual([0.5, 0.5]);
  });

  it.each([0, 0xffffffff, 5000])('reads to the end of the file when the size is %d', (size) => {
    const decoded = decodeWav(wav({ tag: 'data', data: [...HALF, ...HALF], size }));
    expect(decoded!.samples).toHaveLength(2);
  });

  it('returns null for a file that is no WAV with audio', () => {
    expect(decodeWav(new ArrayBuffer(3))).toBeNull();
    expect(decodeWav(wav({ tag: 'LIST', data: [1, 2, 3, 4] }))).toBeNull();
  });
});

it('fetchAndDecodeAudio names the URL and the status of a failed download', async () => {
  globalThis.fetch = jest.fn().mockResolvedValue({ ok: false, status: 404 });
  await expect(fetchAndDecodeAudio('https://x/a.wav')).rejects.toThrow(
    'Failed to fetch https://x/a.wav: HTTP 404'
  );
});

describe('playAudioSamples', () => {
  const contexts: Array<{ close: jest.Mock; source: { onended: (() => void) | null; stop: jest.Mock } }> = [];

  beforeEach(() => {
    contexts.length = 0;
    class FakeContext {
      source = { onended: null, stop: jest.fn(), start: jest.fn(), connect: jest.fn(), buffer: null };
      close = jest.fn().mockResolvedValue(undefined);
      constructor() { contexts.push(this); }
      createBuffer() { return { getChannelData: () => new Float32Array(1) }; }
      createBufferSource() { return this.source; }
    }
    Object.assign(globalThis, { window: { AudioContext: FakeContext } });
  });

  it('closes the context when the audio ends', async () => {
    const playing = playAudioSamples(new Float32Array(1), 16000);
    contexts[0]!.source.onended!();
    await playing;
    expect(contexts[0]!.close).toHaveBeenCalledTimes(1);
  });

  it('ends a stopped playback, and a new one can still be stopped', async () => {
    const first = playAudioSamples(new Float32Array(1), 16000);
    const lateEnd = contexts[0]!.source.onended!;
    const second = playAudioSamples(new Float32Array(1), 16000);
    await first; // without onended
    lateEnd();
    stopAudioPlayback();
    await second;
    expect(contexts[1]!.source.stop).toHaveBeenCalledTimes(1);
  });
});
