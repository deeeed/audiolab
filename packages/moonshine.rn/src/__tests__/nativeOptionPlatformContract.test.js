const fs = require('node:fs');
const path = require('node:path');

const packageRoot = path.resolve(__dirname, '..', '..');

const android = fs.readFileSync(
  path.join(
    packageRoot,
    'android/src/main/java/net/siteed/moonshine/MoonshineModule.kt'
  ),
  'utf8'
);
const ios = fs.readFileSync(
  path.join(packageRoot, 'ios/Moonshine.mm'),
  'utf8'
);

test('forwards external diarization models on Android and iOS', () => {
  expect(android).toMatch(
    /"diarization_model_dir",\s*toFile\(it\.getString\("diarizationModelDir"\)\.orEmpty\(\)\)\.path/
  );
  expect(ios).toContain('addOption(@"diarization_model_dir"');
});

test('never forwards the cluster threshold that Moonshine 0.1 rejects', () => {
  expect(android).not.toContain('speaker_id_cluster_threshold');
  expect(ios).not.toContain('speaker_id_cluster_threshold');
});

test('accepts a file URI for the input recording', () => {
  expect(android).toMatch(
    /"save_input_wav_path",\s*toFile\(it\.getString\("saveInputWavPath"\)\.orEmpty\(\)\)\.path/
  );
  expect(ios).toContain(
    'addOption(@"save_input_wav_path", ResolvedLocalPathString('
  );
});

test('exports package.json', () => {
  expect(require('../../package.json').exports['./package.json']).toBe(
    './package.json'
  );
});
