const fs = require('node:fs');
const path = require('node:path');

const {
  findTinyAsrModelPacks,
  TINYASR_MODEL_PACKS,
  TINYASR_VAD_FILE,
} = require('../models');
const { PACKAGE_VERSION } = require('../version');
const { WASM_HOST_SOURCE } = require('../web/wasmHostSource');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const packageJson = JSON.parse(read('package.json'));

const spec = read('src/NativeTinyAsr.ts');
const methods = [...spec.matchAll(/^ {2}(\w+)\(/gm)].map((match) => match[1]);

test('the version constant follows package.json', () => {
  expect(PACKAGE_VERSION).toBe(packageJson.version);
});

test('iOS and Android implement every method of the spec', () => {
  const ios = read('ios/TinyAsr.mm');
  const android = read(
    'android/src/main/java/net/siteed/tinyasr/TinyAsrModule.kt'
  );
  expect(methods).toContain('transcribeFile');
  for (const method of methods) {
    expect(android).toContain(`override fun ${method}(`);
    // RCTEventEmitter has the two listener methods.
    if (method !== 'addListener' && method !== 'removeListeners') {
      expect(ios).toContain(`- (void)${method}:`);
    }
  }
});

test('every JNI declaration has its C++ function', () => {
  const kotlin = read(
    'android/src/main/java/net/siteed/tinyasr/TinyAsrNative.kt'
  );
  const cpp = read('android/src/main/cpp/tinyasr_jni.cpp');
  const names = [...kotlin.matchAll(/external fun (\w+)\(/g)].map(
    (match) => match[1]
  );
  expect(names.length).toBeGreaterThan(10);
  for (const name of names) {
    expect(cpp).toMatch(new RegExp(`TINYASR_JNI\\(\\w+, ${name}\\)`));
  }
});

test('R8 keeps every name that JNI looks up', () => {
  const rules = read('android/consumer-rules.pro');
  expect(rules).toContain(
    '-keep class net.siteed.tinyasr.TinyAsrNative { native <methods>; }'
  );
  expect(rules).toContain(
    '-keep class net.siteed.tinyasr.TinyAsrException { <init>(byte[], byte[]); }'
  );
  // A rule for the implementing classes misses the ones R8 makes from lambdas.
  expect(rules).toContain(
    '-keep interface net.siteed.tinyasr.TinyAsrProgressListener { *; }'
  );
});

test('the web host has every method the native modules have', () => {
  // The page decodes files, so the worker only sees samples.
  const pageOnly = [
    'addListener',
    'removeListeners',
    'transcribeFile',
    'detectLanguageInFile',
  ];
  for (const method of methods.filter((name) => !pageOnly.includes(name))) {
    expect(WASM_HOST_SOURCE).toContain(`    ${method}: async function`);
  }
});

test('the bridges raise only documented error codes', () => {
  const types = read('src/types/interfaces.ts');
  const sources = [
    read('cpp/tinyasr_core.cpp'),
    read('cpp/wav_reader.cpp'),
    read('ios/TinyAsr.mm'),
    WASM_HOST_SOURCE,
  ].join('\n');
  const codes = [
    ...sources.matchAll(/(?:Error|fail|checked)\(["']([A-Z_]+)["']/g),
  ].map((match) => match[1]);
  expect(codes.length).toBeGreaterThan(10);
  for (const code of codes) expect(types).toContain(`| '${code}'`);
});

test('the catalog lists the official packs', () => {
  expect(TINYASR_MODEL_PACKS).toHaveLength(38);
  expect(TINYASR_VAD_FILE.url).toMatch(
    /^https:\/\/huggingface\.co\/TelegramMessenger\/TinyASR\/resolve\/[a-f0-9]{40}\/models\/silero_vad\.onnx\.gz$/
  );
  expect(findTinyAsrModelPacks('en').map((pack) => pack.id)).toEqual([
    'en-fa',
    'en-km',
    'en-es-it-pt',
    'en-ru-uk',
    'uz',
  ]);
  expect(findTinyAsrModelPacks('UZ')[0]?.id).toBe('uz');
  expect(findTinyAsrModelPacks('sr-latn')[0]?.id).toBe('bg-sr-hr-bs-sl-mk');
  expect(findTinyAsrModelPacks('xx')).toEqual([]);
});

test('bundlers for browsers get the web entry', () => {
  for (const entry of ['import', 'require']) {
    const conditions = packageJson.exports['.'][entry];
    expect(Object.keys(conditions)).toEqual(['types', 'browser', 'default']);
    expect(conditions.browser).toMatch(/\/index\.web\.js$/);
  }
});
