import { joinWords, toEvent, toParagraphs, toWords } from '../utils/transcript';

const word = (text: string, start: number, join = false) => ({
  text,
  start,
  end: start + 0.2,
  ...(join ? { join } : {}),
});

test('converts seconds to whole milliseconds', () => {
  expect(toWords([{ text: 'Hello,', start: 0.52, end: 0.9 }])).toEqual([
    { text: 'Hello,', startMs: 520, endMs: 900, joinsPrevious: false },
  ]);
});

test('joins languages that write no spaces', () => {
  expect(joinWords(toWords([word('你', 0), word('好', 1, true)]))).toBe('你好');
});

test('turns the paragraph model’s line breaks into paragraphs', () => {
  const raw = [
    word('One.', 0),
    word('\n', 0.2, true),
    word('Two', 1, true),
    word('words.', 2),
    word('\n\n', 2.2, true),
    word('Three.', 3, true),
  ];
  const result = toParagraphs(raw);
  expect(result.text).toBe('One.\nTwo words.\n\nThree.');
  expect(result.paragraphs.map((p) => p.text)).toEqual([
    'One.',
    'Two words.',
    'Three.',
  ]);
  expect(result.paragraphs[1]).toMatchObject({ startMs: 1000, endMs: 2200 });
  expect(toWords(raw)).toHaveLength(4);
});

test('has no paragraphs for silence', () => {
  expect(toParagraphs([])).toEqual({ text: '', paragraphs: [] });
});

test('maps every engine event', () => {
  expect(
    toEvent({ type: 'partial', open: [word('a', 0)], tail: [word('b', 1)] })
  ).toMatchObject({ type: 'partial', text: 'a b', stableWordCount: 1 });
  expect(toEvent({ type: 'commit', words: [word('a', 0)] })).toMatchObject({
    type: 'commit',
    segment: { text: 'a', startMs: 0, endMs: 200 },
  });
  expect(toEvent({ type: 'commit', words: [] })).toBeNull();
  expect(toEvent({ type: 'eou', at: 3.1, p: 0.93 })).toEqual({
    type: 'pause',
    atMs: 3100,
    endOfTurnProbability: 0.93,
    isEndOfTurn: true,
  });
  expect(toEvent({ type: 'eou', at: 1, p: 0.5 })).toMatchObject({
    isEndOfTurn: false,
  });
});
