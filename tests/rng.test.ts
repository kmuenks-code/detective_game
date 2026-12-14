import { describe, expect, it } from "vitest";
import { Rng } from "../engine/rng/rng";

const take = (rng: Rng, n: number) => Array.from({ length: n }, () => rng.nextUint32());

describe("Rng", () => {
  it("produces the same sequence for the same seed", () => {
    expect(take(new Rng("abc"), 50)).toEqual(take(new Rng("abc"), 50));
  });

  it("produces different sequences for different seeds", () => {
    expect(take(new Rng("abc"), 10)).not.toEqual(take(new Rng("abd"), 10));
  });

  it("matches the pinned golden vector (guards against accidental algorithm changes)", () => {
    expect(take(new Rng("case-000"), 5)).toEqual(GOLDEN);
  });

  it("next() is in [0, 1)", () => {
    const rng = new Rng("unit");
    for (let i = 0; i < 10_000; i++) {
      const x = rng.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it("int() stays within inclusive bounds and hits both ends", () => {
    const rng = new Rng("int");
    const seen = new Set<number>();
    for (let i = 0; i < 5_000; i++) {
      const x = rng.int(-2, 3);
      expect(Number.isInteger(x)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(-2);
      expect(x).toBeLessThanOrEqual(3);
      seen.add(x);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2, 3]);
    expect(rng.int(7, 7)).toBe(7);
  });

  it("rejects bad arguments", () => {
    const rng = new Rng("bad");
    expect(() => rng.int(3, 1)).toThrow();
    expect(() => rng.int(0.5, 2)).toThrow();
    expect(() => rng.chance(1.5)).toThrow();
    expect(() => rng.pick([])).toThrow();
    expect(() => rng.weighted([["a", 0]])).toThrow();
  });

  it("fork() streams are independent of the parent's position and of each other", () => {
    const parent = new Rng("root");
    const a1 = take(parent.fork("a"), 10);
    take(parent, 100); // consuming the parent must not change its forks
    const b = parent.fork("b");
    take(b, 100); // consuming a sibling must not change another fork
    const a2 = take(parent.fork("a"), 10);
    expect(a2).toEqual(a1);
    expect(take(parent.fork("b"), 10)).not.toEqual(a1);
  });

  it("forks are deterministic across runs and nest", () => {
    expect(take(new Rng("s").fork("x").fork("y"), 5)).toEqual(take(new Rng("s/x/y"), 5));
  });

  it("getState / fromState round-trips and continues the same sequence", () => {
    const rng = new Rng("save");
    take(rng, 37);
    const state = JSON.parse(JSON.stringify(rng.getState()));
    const expected = take(rng, 20);
    expect(take(Rng.fromState(state), 20)).toEqual(expected);
  });

  it("setState refuses a state from another seed", () => {
    expect(() => new Rng("a").setState(new Rng("b").getState())).toThrow();
  });

  it("shuffle returns a permutation without mutating the input", () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = new Rng("shuffle").shuffle(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...out].sort((a, b) => a - b)).toEqual(input);
    expect(new Rng("shuffle").shuffle(input)).toEqual(out);
  });

  it("weighted never picks zero-weight entries and respects weights roughly", () => {
    const rng = new Rng("weights");
    const counts = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 10_000; i++) {
      counts[rng.weighted([["a", 1], ["b", 3], ["c", 0]] as const)]++;
    }
    expect(counts.c).toBe(0);
    expect(counts.b / counts.a).toBeGreaterThan(2.5);
    expect(counts.b / counts.a).toBeLessThan(3.5);
  });

  it("chance(0) is never true, chance(1) always", () => {
    const rng = new Rng("chance");
    for (let i = 0; i < 1000; i++) {
      expect(rng.chance(0)).toBe(false);
      expect(rng.chance(1)).toBe(true);
    }
  });
});

const GOLDEN = [1262902293, 1938835417, 590484283, 3742943881, 4260170335];
