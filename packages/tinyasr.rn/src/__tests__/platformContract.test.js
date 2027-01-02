const fs = require('node:fs');
const path = require('node:path');

const {
  findTinyAsrModelPacks,
  selectTinyAsrModelPack,
  TINYASR_MODEL_PACKS,
  TINYASR_VAD_FILE,
} = require('../models');
const { PACKAGE_VERSION, TINYASR_ENGINE_VERSION } = require('../version');
const { WASM_HOST_SOURCE } = require('../web/wasmHostSource');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const packageJson = JSON.parse(read('package.json'));

const spec = read('src/NativeTinyAsr.ts');
const methods = [...spec.matchAll(/^ {2}(\w+)\(/gm)].map((match) => match[1]);

test('the version constant follows package.json', () => {
  expect(PACKAGE_VERSION).toBe(packageJson.version);
});

test('the engine version constant follows the pinned header', () => {
  const header = read('cpp/include/tinyasr.h');
  expect(header).toContain(
    `Version of the library (its API and the model files it reads): ${TINYASR_ENGINE_VERSION}.`
  );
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
  expect(TINYASR_MODEL_PACKS).toHaveLength(39);
  expect(TINYASR_VAD_FILE.url).toMatch(
    /^https:\/\/huggingface\.co\/TelegramMessenger\/TinyASR\/resolve\/[a-f0-9]{40}\/models\/silero_vad\.onnx\.gz$/
  );
  // The bundled engine has to load every pack the catalog can recommend.
  for (const pack of TINYASR_MODEL_PACKS) {
    expect(pack.minEngineVersion).toBeLessThanOrEqual(TINYASR_ENGINE_VERSION);
  }
});

test('the recommended pack comes first', () => {
  const ids = (...args) => findTinyAsrModelPacks(...args).map(({ id }) => id);
  expect(ids('en')).toEqual([
    'en',
    'en-fa',
    'en-km',
    'en-es-it-pt',
    'en-ru-uk',
    'uz',
  ]);
  expect(ids('en', { engineVersion: 10 })).toEqual([
    'en-ru-uk',
    'en-fa',
    'en-km',
    'en-es-it-pt',
    'uz',
  ]);
  expect(ids('en-GB')).toEqual(['en']);
  expect(ids('UZ')[0]).toBe('uz');
  expect(ids('sr-latn')[0]).toBe('bg-sr-hr-bs-sl-mk');
  expect(ids('xx')).toEqual([]);
  // map passes the index as the second argument.
  expect(['en', 'ru'].map(findTinyAsrModelPacks).map(([p]) => p.id)).toEqual([
    'en',
    'en-ru-uk',
  ]);
});

test('a language or locale selects one pack and the code to recognize with', () => {
  const select = (...args) => {
    const selection = selectTinyAsrModelPack(...args);
    return selection && [selection.pack.id, selection.language];
  };
  expect(select('en')).toEqual(['en', 'en-US']);
  expect(select('en_gb')).toEqual(['en', 'en-GB']);
  expect(select('en-NZ')).toEqual(['en', 'en-US']);
  // An older native library under newer JavaScript cannot load the English pack.
  expect(select('en-GB', { engineVersion: 10 })).toEqual(['en-ru-uk', 'en']);
  expect(select('en', { engineVersion: 9 })).toBeNull();
  expect(select('ru')).toEqual(['en-ru-uk', 'ru']);
  expect(select('es-MX')).toEqual(['en-es-it-pt', 'es']);
  expect(select('zh-Hant-TW')).toEqual(['zh', 'zh-Hant']);
  expect(select('sr_latn')).toEqual(['bg-sr-hr-bs-sl-mk', 'sr-Latn']);
  // The Persian pack replaced en-fa, and gu-bn-… also knows Bengali.
  expect(select('fa')).toEqual(['fa', 'fa']);
  expect(select('bn')).toEqual(['bn', 'bn']);
  expect(select('xx')).toBeNull();
  expect(select('')).toBeNull();
});

test('every offered code is one the pack recognizes', () => {
  const normalize = (code) => code.toLowerCase().replace(/_/g, '-');
  for (const pack of TINYASR_MODEL_PACKS) {
    const known = pack.languages.map(normalize);
    for (const code of pack.offeredLanguages) {
      expect(known).toContain(normalize(code));
    }
  }
});

test('bundlers for browsers get the web entry', () => {
  for (const entry of ['import', 'require']) {
    const conditions = packageJson.exports['.'][entry];
    expect(Object.keys(conditions)).toEqual(['types', 'browser', 'default']);
    expect(conditions.browser).toMatch(/\/index\.web\.js$/);
  }
});
