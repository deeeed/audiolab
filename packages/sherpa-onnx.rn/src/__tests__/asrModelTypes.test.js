const fs = require('fs');
const path = require('path');

const read = (file) =>
  fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8');

const TYPES = read('src/types/interfaces.ts')
  .match(/interface AsrModelConfig[\s\S]*?modelType:([\s\S]*?);/)[1]
  .match(/'(\w+)'/g)
  .map((type) => type.slice(1, -1))
  .filter((type) => type !== 'lstm');

const between = (source, start, end) =>
  source.slice(source.indexOf(start), source.indexOf(end));

const handlers = {
  android: between(
    read('android/src/main/kotlin/net/siteed/sherpaonnx/handlers/ASRHandler.kt'),
    'fun createOfflineModelConfig(',
    'fun createOnlineModelConfig('
  ),
  ios: between(
    read('ios/handlers/SherpaOnnxASRHandler.swift'),
    'func initOfflineAsr(',
    'MARK: - Recognize from samples'
  ),
  web: between(
    read('src/web/features/asr.ts'),
    'function buildOfflineAsrPlan(',
    'function AsrMixin'
  ),
};

test.each(Object.entries(handlers))(
  '%s loads every offline ASR model type',
  (platform, source) => {
    const missing = TYPES.filter((type) => !new RegExp(`["']${type}["']`).test(source));
    // The Kotlin API of sherpa-onnx has no TDNN config.
    expect(missing).toEqual(platform === 'android' ? ['tdnn'] : []);
  }
);

test.each(['android', 'ios'])('%s loads a NeMo transducer as a transducer', (platform) => {
  expect(handlers[platform]).toMatch(/"transducer", "nemo_transducer"/);
  expect(handlers[platform]).not.toMatch(/"nemo_ctc", "nemo_transducer"/);
});
