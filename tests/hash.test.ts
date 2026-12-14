import { describe, expect, it } from "vitest";
import { canonicalJson, hashString, stateHash } from "../engine/util/hash";

describe("canonicalJson", () => {
  it("sorts keys at every depth", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } })).toBe('{"a":{"c":[3,{"e":5,"f":4}],"d":2},"b":1}');
  });

  it("is independent of key insertion order", () => {
    const x = { counters: { a: 1, b: 2 }, fired: ["r1"] };
    const y = { fired: ["r1"], counters: { b: 2, a: 1 } };
    expect(canonicalJson(x)).toBe(canonicalJson(y));
  });

  it("drops undefined object properties (like JSON) but keeps array order", () => {
    expect(canonicalJson({ a: undefined, b: [2, 1] })).toBe('{"b":[2,1]}');
  });

  it("rejects values JSON can't represent faithfully", () => {
    expect(() => canonicalJson({ x: NaN })).toThrow();
    expect(() => canonicalJson({ x: new Map() })).toThrow();
    expect(() => canonicalJson([undefined])).toThrow();
    expect(() => canonicalJson({ f: () => 1 })).toThrow();
  });
});

describe("stateHash", () => {
  it("is stable (golden value)", () => {
    expect(stateHash({ b: [1, 2, { c: null }], a: "x" })).toBe("c70e7e7128657a05ba5922df56d72ca7");
  });

  it("changes when any value changes", () => {
    expect(stateHash({ a: 1 })).not.toBe(stateHash({ a: 2 }));
    expect(hashString("a")).not.toBe(hashString("b"));
  });

  it("is a 128-bit hex string", () => {
    expect(hashString("")).toMatch(/^[0-9a-f]{32}$/);
  });
});
