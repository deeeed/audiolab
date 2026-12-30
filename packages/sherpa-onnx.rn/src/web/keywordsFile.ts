/** Splits at the whitespace the engine splits at, which leaves out the Unicode kinds that \s matches. */
const words = (line: string) => line.split(/[ \t\v\f\r]+/).filter(Boolean);

/**
 * Finds what the engine cannot read in a keywords file. The engine stops the whole WASM module on
 * it. Mirrors KeywordsFile.kt and KeywordsFile.swift.
 */
export function checkKeywords(keywords: Uint8Array, tokens: Uint8Array): void {
  const lines = (data: Uint8Array) =>
    new TextDecoder('utf-8', { ignoreBOM: true }).decode(data).split('\n').map(words);
  const known = new Set(lines(tokens).filter((line) => line.length > 1).map(([token]) => token));
  lines(keywords).forEach((line, index) => {
    for (const word of line) {
      if (known.has(word) || word.startsWith('@')) continue;
      if (!/^[:#]/.test(word)) {
        throw new Error(
          `Line ${index + 1} of the keywords file has '${word}', which is not in the tokens file: ${line.join(' ')}`
        );
      }
      // The engine reads the number a word starts with.
      if (!/^.[+-]?(\d|\.\d|inf|nan)/i.test(word)) {
        throw new Error(
          `Line ${index + 1} of the keywords file has '${word}', which needs a number after '${word[0]}': ${line.join(' ')}`
        );
      }
    }
  });
}
