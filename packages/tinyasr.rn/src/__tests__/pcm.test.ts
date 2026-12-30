import {
  decodeBase64,
  encodeBase64,
  toBase64Pcm,
  toFloat32Pcm,
} from '../utils/pcm';

test.each([0, 1, 2, 3, 4, 12287, 12288, 12289])(
  'encodes %i bytes like btoa does and decodes them again',
  (length) => {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 37) % 256);
    const base64 = encodeBase64(bytes);
    expect(base64).toBe(btoa(String.fromCharCode(...bytes)));
    expect([...decodeBase64(base64)]).toEqual([...bytes]);
  }
);

test('respects the offset of a view', () => {
  const samples = new Int16Array([1, 2, 3, 4]).subarray(1, 3);
  const { base64, format } = toBase64Pcm(samples);
  expect(format).toBe('pcm_s16le');
  expect([...decodeBase64(base64)]).toEqual([2, 0, 3, 0]);
});

test('reads every kind of PCM as the same floats', () => {
  const int16 = new Int16Array([0, 16384, -32768]);
  const floats = [0, 0.5, -1];
  expect([...toFloat32Pcm(int16)]).toEqual(floats);
  expect([...toFloat32Pcm(floats)]).toEqual(floats);
  expect([...toFloat32Pcm(toBase64Pcm(int16))]).toEqual(floats);
  expect([...toFloat32Pcm(toBase64Pcm(floats))]).toEqual(floats);
});

test('copies the samples, because the web backend transfers them', () => {
  const samples = new Float32Array([0.5]);
  expect(toFloat32Pcm(samples).buffer).not.toBe(samples.buffer);
});

test('rejects anything else', () => {
  expect(() => toBase64Pcm('abc' as never)).toThrow('PCM must be');
  expect(() => toFloat32Pcm(null as never)).toThrow('PCM must be');
  expect(() => decodeBase64('a*==')).toThrow('not valid base64');
  expect(() => toFloat32Pcm({ base64: 'AAAA', format: 'pcm_s16le' })).toThrow(
    'multiple of 2'
  );
});
