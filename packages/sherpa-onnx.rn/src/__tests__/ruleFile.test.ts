import { checkRuleFile } from '../web/ruleFile';

const FST = 2125659606;
const TABLE = 2125656924;
const LIST = 5656924;

const codes = (text: string) => Array.from(text, (letter) => letter.charCodeAt(0));

/** Bytes as OpenFst writes them. */
class FstBytes {
  readonly data: number[] = [];

  private number(value: number, size: number) {
    let left = BigInt.asUintN(size * 8, BigInt(value));
    for (let i = 0; i < size; i++, left >>= 8n) this.data.push(Number(left & 255n));
    return this;
  }
  int = (value: number) => this.number(value, 4);
  long = (value: number) => this.number(value, 8);
  string(value: string) {
    this.int(value.length).data.push(...codes(value));
    return this;
  }
  bytes(value: number[]) {
    this.data.push(...value);
    return this;
  }
  private align() {
    while (this.data.length % 16) this.data.push(0);
  }
  private arc = (to = 1) => this.int(65).int(66).int(0).int(to);

  /** Two states and two arcs. */
  vector({ type = 'vector', arc = 'standard', states = 2, names = 0, version = 2, start = 0, to = 1 } = {}) {
    this.int(FST).string(type).string(arc).int(version).int(names ? 3 : 0);
    this.long(3).long(start).long(states).long(2);
    for (let i = 0; i < names; i++) {
      this.int(2125658996).string('names').long(2).long(2).string('a').long(0).string('b').long(1);
    }
    this.int(0).long(2).arc();
    this.arc(to).int(0).long(0);
    return this.data;
  }

  const({ aligned = false, first = 0, to = 1 } = {}) {
    this.int(FST).string('const').string('standard').int(2).int(aligned ? 4 : 0);
    this.long(3).long(0).long(2).long(2);
    if (aligned) this.align();
    for (let i = 0; i < 2; i++) this.int(0).int(first).int(1).int(0).int(0);
    if (aligned) this.align();
    this.arc();
    this.arc(to);
    return this.data;
  }
}

const vector = (options = {}) => new FstBytes().vector(options);
const constant = (options = {}) => new FstBytes().const(options);

function table(fsts: number[][], position = (at: number) => at) {
  const file = new FstBytes().int(TABLE).int(1);
  const at = fsts.map((fst) => {
    const start = file.data.length;
    file.string('rule').bytes(fst);
    return start;
  });
  file.long(fsts.length);
  at.forEach((start) => file.long(position(start)));
  return file.long(fsts.length).data;
}

function list(fsts: number[][]) {
  const file = new FstBytes().int(LIST).int(1);
  fsts.forEach((fst) => file.string('rule').bytes(fst));
  return file.string('').data;
}

function problem(data: number[], archive = true): string | null {
  try {
    checkRuleFile(Uint8Array.from(data), archive);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

const damaged = 'is cut off or damaged';
const unknown = 'is not a rule file the engine can read';

describe('checkRuleFile', () => {
  it.each([
    ['vector', vector()],
    ['names', vector({ names: 2 })],
    ['const', constant()],
    ['aligned const', constant({ aligned: true })],
    ['table', table([vector(), constant()])],
    ['list', list([vector(), constant()])],
  ])('accepts a whole %s and refuses it cut anywhere', (_, data) => {
    expect(problem(data)).toBeNull();
    for (let size = 0; size < data.length; size++) {
      expect([size, problem(data.slice(0, size))]).toEqual([size, size < 4 ? unknown : damaged]);
    }
  });

  it('accepts an archive only as a FAR', () => {
    expect(problem(vector(), false)).toBeNull();
    expect(problem(table([vector()]), false)).toBe(unknown);
    expect(problem(list([vector()]), false)).toBe(unknown);
    expect(problem(codes('<html>'))).toBe(unknown);
  });

  it.each([
    ['an archive without rules', table([])],
    ['a list without rules', list([])],
    ['a rule written to a pipe', vector({ states: -1 })],
    ['a rule without states to start from', vector({ start: -1 })],
    ['a const rule with its own range', constant({ first: 1 })],
  ])('accepts %s', (_, data) => expect(problem(data)).toBeNull());

  it.each([
    ['too many states', vector({ states: Number.MAX_SAFE_INTEGER })],
    ['a negative number of states', vector({ states: -2 })],
    ['an old version', vector({ version: 1 })],
    ['a start that is not there', vector({ start: 2 })],
    ['an arc to a state that is not there', vector({ to: 2 })],
    ['an arc to a negative state', constant({ to: -1 })],
    ['a const range past its arcs', constant({ first: 2 })],
    ['a type that is too long', vector({ type: 'v'.repeat(101) })],
    ['a wrong position in the archive', table([vector(), vector()], () => 8)],
    ['a piped rule in a table', table([vector({ states: -1 })])],
    ['a piped rule in a list', list([vector({ states: -1 })])],
    ['an empty name before the end', [...list([]), ...list([vector()]).slice(8)]],
  ])('refuses %s', (_, data) => expect(problem(data)).toBe(damaged));

  it('names arcs the engine cannot use', () => {
    expect(problem(vector({ arc: 'log' }))).toBe(
      "has rules of type 'vector' with 'log' arcs, expected vector or const with standard arcs"
    );
  });
});
