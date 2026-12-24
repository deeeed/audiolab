#!/usr/bin/env node

// wasm/ is gitignored, so an npm package can go out without it or with files
// from an older build. Check it against wasm-src/ before publishing.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const source = path.join(root, 'wasm-src');
const output = path.join(root, 'wasm');
const errors = [];

for (const build of ['combined', 'threaded']) {
  for (const extension of ['js', 'wasm']) {
    const name = `sherpa-onnx-wasm-${build}.${extension}`;
    if (!fs.existsSync(path.join(output, name))) errors.push(`missing ${name}`);
  }
}

for (const name of fs.readdirSync(source)) {
  const copy = path.join(output, name);
  if (!fs.existsSync(copy)) errors.push(`missing ${name}`);
  else if (
    !fs.readFileSync(copy).equals(fs.readFileSync(path.join(source, name)))
  )
    errors.push(`${name} differs from wasm-src/`);
}

if (errors.length > 0) {
  console.error(`wasm/ is not ready to publish:\n- ${errors.join('\n- ')}`);
  console.error(
    'Build with ./build-sherpa-wasm.sh --combined and scripts/build-wasm-threaded.sh, then copy wasm-src/*.js to wasm/.'
  );
  process.exit(1);
}
console.log('wasm/ has both builds and matches wasm-src/.');
