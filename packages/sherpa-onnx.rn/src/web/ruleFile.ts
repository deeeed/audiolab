/** First four bytes of an FST and of the two kinds of archives. */
const FST = 2125659606;
const TABLE = 2125656924;
const LIST = 5656924;

/**
 * Walks through an OpenFst file or archive the way the engine reads it. The engine stops the whole
 * WASM module on a damaged file, so this finds that first. Mirrors RuleFile.kt and RuleFile.swift.
 */
class RuleFile {
  private readonly view: DataView;
  private at = 0;
  private end: number;

  constructor(data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    this.end = data.byteLength;
  }

  check(archive: boolean): void {
    const format = this.end < 4 ? 0 : this.int();
    if (format === FST) {
      this.at = 0;
      this.fst(false);
    } else if (archive && format === TABLE) this.table();
    else if (archive && format === LIST) this.list();
    else throw new Error('is not a rule file the engine can read');
  }

  /** Named FSTs, then their count, their positions and the count again. */
  private table(): void {
    this.ensure(this.int() === 1);
    this.at = this.end - 8;
    const count = this.long();
    this.ensure(count >= 0 && count <= (this.end - 24) / 8);
    const index = this.end - 8 * (count + 1);
    this.at = index - 8;
    this.ensure(this.long() === count);
    this.end = index - 8;
    // A cut file can end in zeros, which look like a count of none.
    this.ensure(count > 0 || this.end === 8);
    this.at = 8;
    for (let i = 0; i < count; i++) {
      this.ensure(this.at === Number(this.view.getBigInt64(index + 8 * i, true)));
      this.name();
      this.fst(true);
    }
    this.ensure(this.at === this.end);
  }

  /** Named FSTs up to an empty name. */
  private list(): void {
    this.ensure(this.int() === 1);
    while (this.name() > 0) this.fst(true);
    this.ensure(this.at === this.end);
  }

  private fst(archived: boolean): void {
    this.ensure(this.int() === FST);
    const type = this.string();
    const arc = this.string();
    const version = this.int();
    const flags = this.int();
    this.skip(1, 8); // properties
    const start = this.long();
    const states = this.long();
    const arcs = this.long();
    if (!['vector', 'const'].includes(type) || arc !== 'standard') {
      throw new Error(
        `has rules of type '${type}' with '${arc}' arcs, expected vector or const with standard arcs`
      );
    }
    this.ensure(version >= (type === 'vector' ? 2 : 1));
    if (flags & 1) this.symbols();
    if (flags & 2) this.symbols();
    let last = start; // highest state that the start or an arc leads to
    let found = states;
    if (type === 'const') {
      const aligned = version === 1 || (flags & 4) !== 0;
      if (aligned) this.align();
      const table = this.at;
      this.skip(states, 20);
      // The engine follows each state's range of arcs without checking it.
      for (let i = 0; i < states; i++) {
        const state = table + 20 * i;
        this.ensure(
          this.view.getUint32(state + 4, true) + this.view.getUint32(state + 8, true) <= arcs
        );
      }
      if (aligned) this.align();
      last = Math.max(last, this.arcs(arcs));
    } else {
      // A file written to a pipe has -1 states and goes on to its end, so an archive cannot hold one.
      this.ensure(states >= (archived ? 0 : -1));
      let state = 0;
      while (states < 0 ? this.at < this.end : state < states) {
        this.skip(1, 4);
        last = Math.max(last, this.arcs(this.long()));
        state++;
      }
      found = state;
    }
    this.ensure(start >= -1 && last < found);
  }

  /** Highest state that the next `count` arcs lead to. */
  private arcs(count: number): number {
    const from = this.at;
    this.skip(count, 16);
    let last = -1;
    for (let i = 0; i < count; i++) {
      const state = this.view.getInt32(from + 16 * i + 12, true);
      this.ensure(state >= 0);
      if (state > last) last = state;
    }
    return last;
  }

  private symbols(): void {
    this.skip(1, 4);
    this.name();
    this.skip(1, 8);
    for (let left = this.long(); left > 0; left--) {
      this.name();
      this.skip(1, 8);
    }
  }

  private align(): void {
    this.at = Math.ceil(this.at / 16) * 16;
    this.ensure(this.at <= this.end);
  }

  private skip(count: number, size: number): void {
    this.ensure(count >= 0 && count <= Math.floor((this.end - this.at) / size));
    this.at += count * size;
  }

  private int(): number {
    this.skip(1, 4);
    return this.view.getInt32(this.at - 4, true);
  }

  private long(): number {
    this.skip(1, 8);
    return Number(this.view.getBigInt64(this.at - 8, true));
  }

  /** Skips a text and returns its length. */
  private name(): number {
    const length = Math.max(this.int(), 0);
    this.skip(length, 1);
    return length;
  }

  /** Reads a type. Those are short, so a longer one is damage. */
  private string(): string {
    const length = this.name();
    this.ensure(length <= 100);
    let text = '';
    for (let i = this.at - length; i < this.at; i++) {
      text += String.fromCharCode(this.view.getUint8(i));
    }
    return text;
  }

  private ensure(ok: boolean): void {
    if (!ok) throw new Error('is cut off or damaged');
  }
}

/** Throws when the engine cannot read the file. Only a FAR may be an archive. */
export function checkRuleFile(data: Uint8Array, archive: boolean): void {
  new RuleFile(data).check(archive);
}
