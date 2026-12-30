#!/usr/bin/env node
// Writes src/models/catalog.ts from a directory with the official packs. Download `models/` from the
// Hugging Face revision: in the TinyASR Git repository some files are packed differently, so their
// sizes and checksums do not match the URLs in the catalog.
// Loads every pack in the WebAssembly engine to read its languages.
//
//   node scripts/generate-model-catalog.mjs <models directory> <Hugging Face revision>
//
// Needs prebuilt/web/tinyasr.wasm and a Node.js that runs TypeScript (22.18 or later).
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'

import { WASM_HOST_SOURCE } from '../src/web/wasmHostSource.ts'

const [directory, revision] = process.argv.slice(2)
if (!directory || !/^[a-f0-9]{40}$/.test(revision ?? '')) {
  throw new Error('Usage: generate-model-catalog.mjs <models directory> <Hugging Face revision>')
}
const packageRoot = path.resolve(import.meta.dirname, '..')
const wasm = { binary: fs.readFileSync(path.join(packageRoot, 'prebuilt/web/tinyasr.wasm')) }
const host = new Function(`${WASM_HOST_SOURCE}\nreturn createTinyAsrHost`)()(() => {})

function describe(fileName) {
  const packed = fs.readFileSync(path.join(directory, fileName))
  return {
    fileName,
    packedBytes: packed.length,
    unpackedBytes: gunzipSync(packed).length,
    sha256: createHash('sha256').update(packed).digest('hex'),
  }
}

const vad = fs.readFileSync(path.join(directory, 'silero_vad.onnx.gz'))
const packs = []
for (const fileName of fs.readdirSync(directory).filter((name) => name.endsWith('.tzf.gz')).sort()) {
  const model = await host.loadModel({ wasm, model: fs.readFileSync(path.join(directory, fileName)), vad })
  await host.unloadModel(model)
  packs.push({ id: fileName.replace('.tzf.gz', ''), languages: model.languages, ...describe(fileName) })
}
const catalog = {
  revision,
  packs,
  vad: describe('silero_vad.onnx.gz'),
  languageDetector: describe('tinylid.bin.gz'),
  paragraphs: describe('tinypar.tpar.gz'),
}
const output = path.join(packageRoot, 'src/models/catalog.ts')
fs.mkdirSync(path.dirname(output), { recursive: true })
fs.writeFileSync(
  output,
  '// Written by scripts/generate-model-catalog.mjs. Do not edit.\n/* eslint-disable */\n' +
    `export const CATALOG = ${JSON.stringify(catalog, null, 2)} as const;\n`
)
console.log(`Wrote ${packs.length} packs to ${path.relative(packageRoot, output)}`)
process.exit(0)
