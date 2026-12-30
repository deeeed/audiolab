import { AudioTaggingService } from '../services/AudioTaggingService';
import { TtsService } from '../services/TtsService';
import type { ApiInterface } from '../types/api';
import type { TtsModelConfig, TtsOptions } from '../types/interfaces';

const validateLibraryLoaded = async () => ({ loaded: true, status: '' });

describe('TTS lengthScale of one call', () => {
  async function speedOf(options: TtsOptions, lengthScale?: number) {
    const generateTts = jest.fn().mockResolvedValue({ success: true });
    const tts = new TtsService({
      validateLibraryLoaded,
      initTts: async () => ({ success: true, sampleRate: 1, numSpeakers: 1 }),
      generateTts,
    } as unknown as ApiInterface);
    const config: TtsModelConfig = { modelDir: '/m', ttsModelType: 'vits', modelFile: 'm', tokensFile: 't', lengthScale };
    await tts.initialize(config);
    await tts.generateSpeech('Hello', options);
    return generateTts.mock.calls[0][0].speakingRate;
  }

  it('becomes the speed', async () => {
    expect(await speedOf({ lengthScale: 2 })).toBe(0.5);
    expect(await speedOf({ lengthScale: 2, speakingRate: 1.5 })).toBe(0.75);
    expect(await speedOf({ speakingRate: 1.5 })).toBe(1.5);
    expect(await speedOf({}, 1.2)).toBe(1);
  });

  it('replaces the one from initialize() even when the speed is 1', async () => {
    const speed = await speedOf({ lengthScale: 1 }, 1.2);
    // The engine takes 32-bit floats and falls back to the init value at exactly 1.
    expect(Math.fround(speed)).not.toBe(1);
    expect(speed).toBeCloseTo(1, 5);
    expect(await speedOf({ lengthScale: 1 })).toBe(1);
  });
});

it('audio tagging returns the first topK events of a call', async () => {
  const events = ['a', 'b', 'c'].map((name, index) => ({ name, index, prob: 1 }));
  const tagging = new AudioTaggingService({
    validateLibraryLoaded,
    initAudioTagging: async () => ({ success: true }),
    processAndComputeAudioTagging: async () => ({ success: true, durationMs: 1, events }),
  } as unknown as ApiInterface);
  await tagging.initialize({ modelDir: '/m', modelType: 'ced' });
  const count = async (topK?: number) => (await tagging.processAndCompute({ filePath: '/a.wav', topK })).events!.length;
  expect([await count(2), await count(), await count(-1), await count(9)]).toEqual([2, 3, 3, 3]);
});
