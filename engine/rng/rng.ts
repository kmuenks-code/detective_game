import { cyrb128 } from "../util/hash";

/**
 * Seeded, forkable PRNG (sfc32). All randomness in engine/ and compiler/ goes through this.
 *
 * - `new Rng(seed)`: the same seed string always produces the same sequence.
 * - `fork(label)`: an independent child stream derived from the *seed* and the label, not from
 *   the parent's current position. Give every generator / subsystem / action its own fork, so
 *   adding or consuming one stream never shifts another.
 * - `getState()` / `Rng.fromState()`: plain JSON for save files.
 */

export interface RngState {
  seed: string;
  s: [number, number, number, number];
}

const WARMUP = 15;
const TWO_POW_32 = 4294967296;

export class Rng {
  readonly seed: string;
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: string) {
    this.seed = seed;
    [this.a, this.b, this.c, this.d] = cyrb128(seed);
    for (let i = 0; i < WARMUP; i++) this.nextUint32();
  }

  static fromState(state: RngState): Rng {
    const rng = new Rng(state.seed);
    rng.setState(state);
    return rng;
  }

  /** Next raw unsigned 32-bit integer. */
  nextUint32(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** Float in [0, 1). */
  next(): number {
    return this.nextUint32() / TWO_POW_32;
  }

  /** Integer in [min, max], both inclusive. */
  int(min: number, max: number): number {
    if (!Number.isInteger(min) || !Number.isInteger(max)) throw new Error("Rng.int: bounds must be integers");
    if (max < min) throw new Error(`Rng.int: max (${max}) < min (${min})`);
    const span = max - min + 1;
    if (span > TWO_POW_32) throw new Error("Rng.int: range too large");
    // Rejection sampling keeps the distribution exactly uniform.
    const limit = TWO_POW_32 - (TWO_POW_32 % span);
    let x = this.nextUint32();
    while (x >= limit) x = this.nextUint32();
    return min + (x % span);
  }

  /** Float in [min, max). */
  float(min: number, max: number): number {
    if (max < min) throw new Error(`Rng.float: max (${max}) < min (${min})`);
    return min + this.next() * (max - min);
  }

  /** True with probability p (0..1). */
  chance(p: number): boolean {
    if (p < 0 || p > 1 || Number.isNaN(p)) throw new Error(`Rng.chance: p must be in [0, 1], got ${p}`);
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error("Rng.pick: empty list");
    return items[this.int(0, items.length - 1)]!;
  }

  /** Pick by weight. Weights must be >= 0 with a positive total. */
  weighted<T>(entries: readonly (readonly [T, number])[]): T {
    let total = 0;
    for (const [, w] of entries) {
      if (!(w >= 0) || !Number.isFinite(w)) throw new Error(`Rng.weighted: invalid weight ${w}`);
      total += w;
    }
    if (total <= 0) throw new Error("Rng.weighted: total weight must be positive");
    let r = this.next() * total;
    for (const [value, w] of entries) {
      if (r < w) return value;
      r -= w;
    }
    // Floating-point edge: fall back to the last entry with positive weight.
    for (let i = entries.length - 1; i >= 0; i--) if (entries[i]![1] > 0) return entries[i]![0];
    throw new Error("unreachable");
  }

  /** Returns a shuffled copy (Fisher–Yates). The input is not modified. */
  shuffle<T>(items: readonly T[]): T[] {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  }

  /** Independent child stream for `label`. Depends only on this stream's seed, not its position. */
  fork(label: string): Rng {
    return new Rng(`${this.seed}/${label}`);
  }

  getState(): RngState {
    return { seed: this.seed, s: [this.a, this.b, this.c, this.d] };
  }

  setState(state: RngState): void {
    if (state.seed !== this.seed) throw new Error("Rng.setState: state belongs to a different seed");
    [this.a, this.b, this.c, this.d] = state.s.map((x) => x | 0) as [number, number, number, number];
  }
}
