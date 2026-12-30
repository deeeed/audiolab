#!/usr/bin/env node
// Checks that the npm package and the pinned native artifacts belong together.
//
//   --require-artifacts  Fail when a locally built artifact is missing. Publishing needs the WASM
//                        files on disk, because npm ships them.

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const requireArtifacts = process.argv.includes('--require-artifacts')
const packageJson = JSON.parse(read('package.json'))
const pinned = packageJson.tinyasrArtifacts

const ANDROID_ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86_64']
const ARTIFACTS = [
  {
    file: 'prebuilt/ios/TinyAsr.xcframework.zip',
    metadata: 'prebuilt/ios/build-metadata.json',
    key: 'xcframeworkSha256',
    sha256: pinned?.ios?.xcframeworkSha256,
    entries: [
      'TinyAsr.xcframework/Info.plist',
      'TinyAsr.xcframework/LICENSE',
      ...['ios-arm64', 'ios-arm64-simulator'].flatMap((slice) =>
        ['libtinyasr.a', 'Headers/tinyasr.h', 'Headers/tinylid.h', 'Headers/module.modulemap'].map(
          (name) => `TinyAsr.xcframework/${slice}/${name}`
        )
      ),
    ],
  },
  {
    file: 'prebuilt/android/TinyAsr-Android.aar',
    metadata: 'prebuilt/android/build-metadata.json',
    key: 'aarSha256',
    sha256: pinned?.android?.aarSha256,
    entries: [
      'AndroidManifest.xml',
      'LICENSE',
      ...ANDROID_ABIS.map((abi) => `jni/${abi}/libtinyasr-jni.so`),
    ],
  },
  {
    file: 'prebuilt/web/tinyasr.wasm',
    metadata: 'prebuilt/web/build-metadata.json',
    key: 'wasmSha256',
    sha256: pinned?.web?.wasmSha256,
    npm: true,
  },
  {
    file: 'prebuilt/web/tinyasr-relaxed.wasm',
    metadata: 'prebuilt/web/build-metadata.json',
    key: 'relaxedWasmSha256',
    sha256: pinned?.web?.relaxedWasmSha256,
    npm: true,
  },
]

function read(relativePath) {
  return fs.readFileSync(path.join(PACKAGE_ROOT, relativePath), 'utf8')
}

function check(condition, message) {
  if (!condition) throw new Error(message)
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: PACKAGE_ROOT,
    encoding: 'utf8',
    maxBuffer: 100 * 1024 * 1024,
  })
  check(result.status === 0, `${command} ${args.join(' ')} failed:\n${result.stdout}${result.stderr}`)
  return result.stdout
}

function listArchive(file) {
  return run('unzip', ['-Z1', file])
    .split('\n')
    .map((entry) => entry.replace(/^\.\//, ''))
    .filter(Boolean)
}

// 1. The pins agree with what the builds recorded and with the submodule.
const gitlink = spawnSync('git', ['ls-files', '--stage', 'third_party/tinyasr'], {
  cwd: PACKAGE_ROOT,
  encoding: 'utf8',
}).stdout
if (gitlink) {
  check(
    gitlink.includes(packageJson.tinyasrCommit),
    `The third_party/tinyasr gitlink is not at tinyasrCommit ${packageJson.tinyasrCommit}`
  )
}
for (const { file, metadata, key, sha256 } of ARTIFACTS) {
  check(/^[a-f0-9]{64}$/.test(sha256 ?? ''), `package.json must pin the SHA-256 of ${file}`)
  const built = JSON.parse(read(metadata))
  for (const field of ['tinyasrVersion', 'tinyasrBuild', 'tinyasrCommit']) {
    check(built[field] === packageJson[field], `${metadata}: ${field} differs from package.json`)
  }
  check(built[key] === sha256, `${metadata}: ${key} differs from the pin in package.json`)
}

// 2. Local artifacts are the pinned ones and complete.
for (const { file, sha256, entries } of ARTIFACTS) {
  const absolutePath = path.join(PACKAGE_ROOT, file)
  if (!fs.existsSync(absolutePath)) {
    check(!requireArtifacts, `Missing ${file}. Build it or download the release artifact.`)
    console.log(`${file}: not built here, only its pin was checked`)
    continue
  }
  const actual = createHash('sha256').update(fs.readFileSync(absolutePath)).digest('hex')
  check(actual === sha256, `${file}: SHA-256 is ${actual}, package.json pins ${sha256}`)
  if (entries) {
    const present = listArchive(file)
    for (const entry of entries) check(present.includes(entry), `${file} misses ${entry}`)
  }
  console.log(`${file}: matches its pin`)
}

// 3. npm ships the small files and leaves the large ones to the ensure scripts.
const packed = run('npm', ['pack', '--json', '--dry-run', '--ignore-scripts'])
const files = JSON.parse(packed.slice(packed.search(/\[\s*\{/)))[0].files.map((entry) => entry.path)
const required = [
  'TinyAsr.podspec',
  'THIRD_PARTY_NOTICES.md',
  'licenses/TinyASR-Apache-2.0.txt',
  'licenses/Silero-VAD-MIT.txt',
  'scripts/ensure-ios-artifacts.sh',
  'scripts/ensure-android-artifacts.sh',
  ...ARTIFACTS.filter(
    ({ file, npm }) => npm && (requireArtifacts || fs.existsSync(path.join(PACKAGE_ROOT, file)))
  ).map(({ file }) => file),
]
for (const file of required) check(files.includes(file), `The npm package misses ${file}`)
const leaked = files.filter((file) => /\.(a|so|aar|zip|tzf|gz)$|\.xcframework\/|^third_party\//.test(file))
check(leaked.length === 0, `The npm package must not include ${leaked.join(', ')}`)

console.log('TinyASR native release validation passed.')
