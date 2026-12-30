import { checkKeywords } from '../web/keywordsFile';


const TOKENS = '<blk> 0\r\n▁HE 1\r\nY 2\r\n▁ 3\r\n:x 4\r\nLONE\r\n';
const check = (keywords: string) => () =>
  checkKeywords(new TextEncoder().encode(keywords), new TextEncoder().encode(TOKENS));

// The same cases as KeywordsFileTest.kt.
describe('checkKeywords', () => {
  it('accepts what the engine accepts', () => {
    expect(check('▁HE Y :1.5 #0.35 @HEY\r\n\n  Y\t▁HE :-.5 #1e-2x\n:x @\nY :0e-99 #inf\n')).not.toThrow();
    expect(check('')).not.toThrow();
  });

  it('names the line and the token that is not in the tokens file', () => {
    expect(check('▁HE Y\nHEY Y\n')).toThrow(
      "Line 2 of the keywords file has 'HEY', which is not in the tokens file: HEY Y"
    );
    // The engine skips a tokens line with one field, and does not split at Unicode spaces.
    expect(check('LONE')).toThrow("has 'LONE'");
    expect(check('Y\u3000Y')).toThrow("has 'Y\u3000Y'");
  });

  it('names a score or threshold that is not a number', () => {
    expect(check('▁HE : 1.5')).toThrow("has ':', which needs a number after ':'");
    expect(check('▁HE #high')).toThrow("has '#high', which needs a number after '#'");
    for (const number of [':1e999', ':-1e999', ':1e-999', '#4e38', ':0x1p999']) {
      expect(check(`Y ${number}`)).toThrow(`has '${number}', which needs a number`);
    }
  });
});
