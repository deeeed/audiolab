import type { RawEvent, RawWord } from '../types/backend';
import type {
  TinyAsrEvent,
  TinyAsrSegment,
  TinyAsrWord,
} from '../types/interfaces';

// The paragraph model inserts these as words of their own.
function isLineBreak(word: RawWord): boolean {
  return word.text === '\n' || word.text === '\n\n';
}

export function toWords(raw: readonly RawWord[]): TinyAsrWord[] {
  return raw
    .filter((word) => !isLineBreak(word))
    .map((word) => ({
      text: word.text,
      startMs: Math.round(word.start * 1000),
      endMs: Math.round(word.end * 1000),
      joinsPrevious: word.join === true,
    }));
}

export function joinWords(words: readonly TinyAsrWord[]): string {
  return words
    .map((word, index) =>
      index === 0 || word.joinsPrevious ? word.text : ` ${word.text}`
    )
    .join('');
}

function toSegment(words: TinyAsrWord[]): TinyAsrSegment {
  return {
    text: joinWords(words),
    words,
    startMs: words[0]?.startMs ?? 0,
    endMs: words[words.length - 1]?.endMs ?? 0,
  };
}

/** Text and paragraphs of words that may contain line breaks. */
export function toParagraphs(raw: readonly RawWord[]): {
  text: string;
  paragraphs: TinyAsrSegment[];
} {
  const paragraphs: TinyAsrSegment[] = [];
  let text = '';
  let separator = '';
  let current: RawWord[] = [];
  const close = (): void => {
    if (current.length === 0) return;
    const segment = toSegment(toWords(current));
    text += (paragraphs.length > 0 ? separator : '') + segment.text;
    paragraphs.push(segment);
    current = [];
  };
  for (const word of raw) {
    if (isLineBreak(word)) {
      close();
      separator = word.text;
    } else {
      current.push(word);
    }
  }
  close();
  return { text, paragraphs };
}

/** Joins the text of segments that follow each other without a line break. */
export function joinSegments(segments: readonly TinyAsrSegment[]): string {
  return joinWords(segments.flatMap((segment) => segment.words));
}

/** Null for events without words, which the engine sends when nothing is recognized yet. */
export function toEvent(raw: RawEvent): TinyAsrEvent | null {
  switch (raw.type) {
    case 'commit': {
      const segment = toSegment(toWords(raw.words));
      return segment.words.length > 0 ? { type: 'commit', segment } : null;
    }
    case 'replace':
      return { type: 'replace', ...toParagraphs(raw.words) };
    case 'partial': {
      const open = toWords(raw.open);
      const words = [...open, ...toWords(raw.tail)];
      return {
        type: 'partial',
        text: joinWords(words),
        words,
        stableWordCount: open.length,
      };
    }
    case 'eou':
      return {
        type: 'pause',
        atMs: Math.round(raw.at * 1000),
        endOfTurnProbability: raw.p,
        isEndOfTurn: raw.p > 0.5,
      };
    default:
      return null;
  }
}
