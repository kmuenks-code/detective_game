import { describe, expect, it } from "vitest";
import { validateBaked } from "../compiler/validate";
import { longEdges, makeTravelTime, type TravelEntry } from "../engine/model/travel";
import { bakeRaw, fileData, toyRaw } from "./helpers";

const L = (s: string) => `case-000:loc.${s}` as TravelEntry["between"][0];
const edge = (a: string, b: string, minutes: number): TravelEntry => ({ between: [L(a), L(b)], minutes });

describe("travel as a road graph", () => {
  const roads = [edge("a", "b", 5), edge("b", "c", 7), edge("c", "d", 4), edge("a", "d", 30), edge("x", "y", 3)];
  const travel = makeTravelTime(roads, 15);

  it("uses the shortest path through listed places, both ways", () => {
    expect(travel(L("a"), L("c"))).toBe(12);
    expect(travel(L("c"), L("a"))).toBe(12);
    expect(travel(L("a"), L("d"))).toBe(16); // via b and c, not the 30-min road
  });

  it("a place to itself is 0; disconnected or unknown places take the default", () => {
    expect(travel(L("b"), L("b"))).toBe(0);
    expect(travel(L("a"), L("x"))).toBe(15);
    expect(travel(L("a"), L("nowhere"))).toBe(15);
  });

  it("keeps the shorter of two entries for the same pair", () => {
    expect(makeTravelTime([edge("a", "b", 9), edge("b", "a", 4)], 15)(L("a"), L("b"))).toBe(4);
  });

  it("finds entries that a path through other places beats", () => {
    expect(longEdges(roads)).toEqual([{ index: 3, minutes: 30, shortest: 16 }]);
  });

  it("is independent of entry order", () => {
    const shuffled = [roads[4]!, roads[2]!, roads[0]!, roads[3]!, roads[1]!];
    const t2 = makeTravelTime(shuffled, 15);
    for (const p of ["a", "b", "c", "d", "x", "y"]) for (const q of ["a", "b", "c", "d", "x", "y"]) expect(t2(L(p), L(q))).toBe(travel(L(p), L(q)));
  });

  it("case:check warns about a never-used entry, at its file and path", () => {
    const raw = toyRaw();
    fileData(raw, "world/travel.json").travel[1].minutes = 40; // bakery ↔ river lot; via main street is 10
    const w = validateBaked(bakeRaw(raw)).filter((f) => f.check === "travel");
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ severity: "warning", file: "world/travel.json", path: "travel[1].minutes" });
    expect(w[0]!.message).toMatch(/listed as 40 min, but the road graph has a 10-min path/);
  });

  it("case-000 has no never-used entries", () => {
    expect(validateBaked(bakeRaw()).filter((f) => f.check === "travel")).toEqual([]);
  });
});
