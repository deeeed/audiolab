/** Splits at the whitespace the engine splits at, which leaves out the Unicode kinds that \s matches. */
const words = (line: string) => line.split(/[ \t\v\f\r]+/).filter(Boolean);

/**
 * The engine reads the number a word starts with. It also stops on a number that does not fit in a
 * 32-bit float. Hexadecimal ones are refused.
 */
function startsWithFloat(text: string): boolean {
  const number = /^[+-]?(?!0x)(?:((?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)|inf|nan)/i.exec(text);
  if (!number) return false;
  const digits = number[1];
  if (!digits) return true;
  const value = Math.fround(Number(digits));
  if (value >= 2 ** -126) return Number.isFinite(value);
  return !/[1-9]/.test(digits.split(/e/i)[0]!);
}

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
      if (!startsWithFloat(word.slice(1))) {
        throw new Error(
          `Line ${index + 1} of the keywords file has '${word}', which needs a number after '${word[0]}': ${line.join(' ')}`
        );
      }
    }
  });
}
