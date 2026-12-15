import { describe, expect, it } from "vitest";
import type { TimelineEntry } from "../engine/model/timeline";
import { analyzeTimeline, checkEntry, withoutEntry } from "../engine/player/timeline";
import type { QueryContext } from "../engine/query/context";
import type { Command } from "../engine/runtime/commands";
import { fromSave, gameHash, startGame, step, toSave, type GameState } from "../engine/runtime/game";
import { run, toyRuntime, V, WAIT } from "./helpers";

const NS = "case-000";
const MAIN_CAM = `${NS}:src.main_st_camera`;
const VAN = `${NS}:veh.van`;
const EMPLOYEE = `${NS}:char.employee`;
const BAKERY = `${NS}:loc.bakery`;
const MAIN_ST = `${NS}:loc.main_street`;
const RIVER = `${NS}:loc.river_lot`;

const FOOTAGE: Command[] = [
  V(MAIN_ST),
  { type: "act", action: "campaign:act.request_footage" as never, target: MAIN_CAM as never, window: { from: -480, to: -360 }, authorization: "consent", citations: [] },
  { type: "wait", until: "inbox" },
];

const add = (entry: Record<string, unknown>): Command => ({ type: "timeline_add", entry } as never);

describe("timeline commands", () => {
  const rt = toyRuntime();
  const withRecords = run(rt, FOOTAGE);
  const record = Object.keys(withRecords.player.evidence)[0]!;

  const ok = (s: GameState, c: Command) => {
    const r = step(rt, s, c);
    if (!r.ok) throw new Error(r.errors.join("; "));
    return r.state;
  };
  const errors = (s: GameState, c: Command) => {
    const r = step(rt, s, c);
    return r.ok ? [] : r.errors;
  };

  it("adds, edits and deletes entries without spending time or touching the action log", () => {
    let s = ok(withRecords, add({ lane: "confirmed", from: -420, text: "The van passes Main Street", place: MAIN_ST, entities: [VAN, VAN], evidence: [record] }));
    s = ok(s, add({ lane: "hypothesis", from: -400, to: -380, text: "Someone drove it to the river" }));
    expect(s.player.timeline.map((e) => e.id)).toEqual(["t1", "t2"]);
    expect(s.player.timeline[0]!.entities).toEqual([VAN]); // duplicates dropped
    expect(s.player.clock).toBe(withRecords.player.clock);
    expect(s.player.log).toEqual(withRecords.player.log);

    s = ok(s, { type: "timeline_edit", id: "t2", entry: { lane: "unverified", from: -400, text: "Driven to the river", place: RIVER, entities: [VAN], evidence: [record] } } as never);
    expect(s.player.timeline[1]).toMatchObject({ id: "t2", lane: "unverified", place: RIVER });
    expect(s.player.timeline[1]!.to).toBeUndefined();

    s = ok(s, { type: "timeline_delete", id: "t1" });
    s = ok(s, add({ lane: "hypothesis", from: 0, text: "Later" }));
    expect(s.player.timeline.map((e) => e.id)).toEqual(["t2", "t3"]); // ids are not reused while t2 exists
    expect(errors(s, { type: "timeline_delete", id: "t9" })).toEqual(['No timeline entry "t9"']);
    expect(errors(s, { type: "timeline_edit", id: "t9", entry: { lane: "hypothesis", from: 0, text: "x" } } as never)).toEqual(['No timeline entry "t9"']);
  });

  it("refuses entries that name what the player doesn't know or hold", () => {
    const s = withRecords;
    expect(errors(s, add({ lane: "confirmed", from: 0, text: "x" }))).toEqual([expect.stringMatching(/confirmed entry needs at least one record/)]);
    expect(errors(s, add({ lane: "hypothesis", from: 0, text: "x", entities: [`${NS}:char.neighbor`] }))).toEqual([`You don't know "${NS}:char.neighbor"`]);
    expect(errors(s, add({ lane: "hypothesis", from: 0, text: "x", place: `${NS}:loc.employee_home` }))).toEqual([`You don't know a place "${NS}:loc.employee_home"`]);
    expect(errors(s, add({ lane: "hypothesis", from: 0, text: "x", entities: [BAKERY] }))).toEqual([expect.stringMatching(/Bakery is a place/)]);
    expect(errors(s, add({ lane: "hypothesis", from: 0, text: "x", evidence: [`${NS}:ev.nothing`] }))).toEqual([`You don't hold record "${NS}:ev.nothing"`]);
    expect(errors(s, add({ lane: "hypothesis", from: 0, text: "x", sameAs: "t4" }))).toEqual(['No timeline entry "t4"']);
    expect(errors(s, add({ lane: "hypothesis", from: 10, to: 5, text: "x" })).join()).toMatch(/end must not be before the start/);
    expect(errors(s, add({ lane: "hypothesis", from: 0, text: "  " })).join()).toMatch(/Say what happened/);
    expect(errors(s, add({ lane: "maybe", from: 0, text: "x" })).length).toBeGreaterThan(0);
  });

  it("refuses a loop of accounts, and keeps groups together when an entry is deleted", () => {
    let s = ok(withRecords, add({ lane: "hypothesis", from: 0, text: "a" }));
    s = ok(s, add({ lane: "hypothesis", from: 10, text: "b", sameAs: "t1" }));
    s = ok(s, add({ lane: "hypothesis", from: 20, text: "c", sameAs: "t2" }));
    expect(errors(s, { type: "timeline_edit", id: "t1", entry: { lane: "hypothesis", from: 0, text: "a", sameAs: "t3" } } as never)).toEqual([expect.stringMatching(/loop/)]);
    expect(errors(s, { type: "timeline_edit", id: "t1", entry: { lane: "hypothesis", from: 0, text: "a", sameAs: "t1" } } as never)).toEqual([expect.stringMatching(/itself/)]);
    s = ok(s, { type: "timeline_delete", id: "t2" });
    expect(s.player.timeline.find((e) => e.id === "t3")!.sameAs).toBe("t1");
    s = ok(s, { type: "timeline_delete", id: "t1" });
    expect(s.player.timeline.find((e) => e.id === "t3")!.sameAs).toBeUndefined();
  });

  it("works after the case is over", () => {
    const ended = run(rt, [WAIT(3000)], {}, withRecords);
    expect(ended.player.ended).toBeDefined();
    expect(step(rt, ended, WAIT(10)).ok).toBe(false);
    const s = ok(ended, add({ lane: "hypothesis", from: 0, text: "Looking back" }));
    expect(s.player.timeline).toHaveLength(1);
  });

  it("is deterministic and survives a save", () => {
    const cmds: Command[] = [...FOOTAGE, add({ lane: "hypothesis", from: -400, text: "Somebody took it", entities: [EMPLOYEE] })];
    const a = run(rt, cmds);
    expect(gameHash(a)).toBe(gameHash(run(toyRuntime(), cmds)));
    expect(gameHash(a)).not.toBe(gameHash(run(rt, FOOTAGE)));
    const restored = fromSave(rt, JSON.parse(JSON.stringify(toSave(rt, a))));
    expect(restored.player.timeline).toEqual(a.player.timeline);
    expect(gameHash(restored)).toBe(gameHash(a));
  });

  it("refuses a save made with different case data, and reads a version-1 save", () => {
    const save = toSave(rt, startGame(rt));
    expect(() => fromSave(rt, { ...save, caseHash: "0".repeat(32) })).toThrow(/data has changed/);
    const { caseHash: _unused, ...rest } = save;
    void _unused;
    const v1 = { ...rest, schemaVersion: 1, player: { ...save.player, timeline: undefined } };
    expect(fromSave(rt, JSON.parse(JSON.stringify(v1))).player.timeline).toEqual([]);
    expect(() => fromSave(rt, { ...save, schemaVersion: 9 })).toThrow(/Not a save this version can read/);
  });
});

// ---------- Layout, on a hand-built context ----------

/** A context that knows a town with a store inside it, a river lot, and two people and a car. */
function ctx(): QueryContext {
  const kinds: Record<string, "location" | "character" | "vehicle"> = {
    "case-000:loc.town": "location",
    "case-000:loc.store": "location",
    "case-000:loc.river": "location",
    "case-000:char.a": "character",
    "case-000:char.b": "character",
    "case-000:veh.car": "vehicle",
  };
  return {
    spec: () => undefined,
    entity: (id) => (kinds[id] ? { id, kind: kinds[id]!, label: id.split(".")[1]!, identifiers: [] } : undefined),
    placeWithParts: (id) => new Set(id === "case-000:loc.town" ? [id, "case-000:loc.store"] : [id]),
    formatTime: (t) => String(t),
    dayOf: () => "D0",
  };
}

const entry = (id: string, from: number, more: Partial<TimelineEntry> = {}): TimelineEntry => ({ id, lane: "hypothesis", from, text: id, entities: [], evidence: [], ...more }) as TimelineEntry;

describe("timeline layout", () => {
  const A = "case-000:char.a";
  const CAR = "case-000:veh.car";
  const TOWN = "case-000:loc.town" as TimelineEntry["place"];
  const STORE = "case-000:loc.store" as TimelineEntry["place"];
  const RIVER_LOT = "case-000:loc.river" as TimelineEntry["place"];

  const layout = (v: ReturnType<typeof analyzeTimeline>) =>
    v.rows.map((r) => (r.kind === "gap" ? `gap ${r.minutes}` : r.cards.map((c) => c.entry.id).join("+") + (r.ongoing.length ? ` (with ${r.ongoing.map((c) => c.entry.id).join("+")})` : "")));

  it("gives each start time a row, lists what is still going on, and shows long empty stretches as gaps", () => {
    const v = analyzeTimeline([entry("t1", 0, { to: 30 }), entry("t2", 20), entry("t6", 20), entry("t3", 30), entry("t4", 200), entry("t5", 230)], ctx(), { gapMinutes: 60 });
    expect(layout(v)).toEqual(["t1", "t2+t6 (with t1)", "t3 (with t1)", "gap 170", "t4", "t5"]);
    // 30 minutes between t4 and t5 is under the threshold: no gap row; over it, one.
    expect(analyzeTimeline([entry("t1", 0), entry("t2", 30)], ctx(), { gapMinutes: 20 }).rows.map((r) => r.kind)).toEqual(["entries", "gap", "entries"]);
    expect(v).toMatchObject({ shown: 6, total: 6, conflicts: [] });
  });

  it("doesn't let a long entry swallow the rows it spans, and counts it as covering its time", () => {
    const v = analyzeTimeline([entry("t1", 0, { to: 2000 }), entry("t2", 300), entry("t3", 900), entry("t4", 2500)], ctx(), { gapMinutes: 60 });
    expect(layout(v)).toEqual(["t1", "t2 (with t1)", "t3 (with t1)", "gap 500", "t4"]);
    // Before T0 too (negative times).
    expect(layout(analyzeTimeline([entry("t1", -500), entry("t2", -300)], ctx()))).toEqual(["t1", "gap 200", "t2"]);
  });

  it("flags the same person or thing in two places at once, but not in a place and a place inside it", () => {
    const entries = [
      entry("t1", 0, { to: 60, place: STORE, entities: [A] as never }),
      entry("t2", 30, { place: RIVER_LOT, entities: [A, CAR] as never }),
      entry("t3", 30, { place: TOWN, entities: [A] as never }), // the store is in the town: no conflict with t1
      entry("t4", 45, { place: RIVER_LOT, entities: [CAR] as never }),
      entry("t5", 90, { place: STORE, entities: [A] as never }), // after t1 ends: fine
      entry("t6", 30, { entities: [A] as never }), // no place: never conflicts
    ];
    const v = analyzeTimeline(entries, ctx());
    expect(v.conflicts).toEqual([
      ["t1", "t2"],
      ["t2", "t3"],
    ]);
    const cards = v.rows.flatMap((r) => (r.kind === "entries" ? r.cards : []));
    expect(cards.find((c) => c.entry.id === "t2")!.conflicts).toEqual(["t1", "t3"]);
    expect(cards.find((c) => c.entry.id === "t5")!.conflicts).toEqual([]);
  });

  it("shows accounts of the same event together, with how far apart they put it", () => {
    const entries = [entry("t1", 75, { lane: "confirmed" }), entry("t2", 120, { lane: "reported", sameAs: "t1" }), entry("t3", 400)];
    const v = analyzeTimeline(entries, ctx(), { gapMinutes: 30 });
    const first = v.rows[0]!;
    expect(first.kind === "entries" && first.cards.map((c) => [c.entry.id, c.group, c.offset])).toEqual([
      ["t1", "t1", 0],
      ["t2", "t1", 45],
    ]);
    const last = v.rows.at(-1)!;
    expect(last.kind === "entries" && last.cards[0]).toMatchObject({ entry: { id: "t3" } });
    expect(last.kind === "entries" && last.cards[0]!.group).toBeUndefined();
  });

  it("narrows to one person, place or set of lanes; gaps follow what is shown", () => {
    const entries = [
      entry("t1", 0, { entities: [A] as never }),
      entry("t2", 60, { place: STORE }),
      entry("t3", 200, { entities: [A] as never, lane: "confirmed", evidence: ["case-000:ev.x"] as never }),
    ];
    const onA = analyzeTimeline(entries, ctx(), { focus: A, gapMinutes: 60 });
    expect(onA.shown).toBe(2);
    expect(onA.rows.map((r) => r.kind)).toEqual(["entries", "gap", "entries"]);
    expect(analyzeTimeline(entries, ctx(), { focus: "case-000:loc.town" }).shown).toBe(1); // the store is inside the town
    expect(analyzeTimeline(entries, ctx(), { lanes: ["confirmed"] }).rows).toHaveLength(1);
  });

  it("checks entries against the context only", () => {
    const check = { ctx: ctx(), holds: (id: string) => id === "case-000:ev.x", entries: [] };
    expect(checkEntry({ lane: "reported", from: 0, text: "x", entities: [], evidence: ["case-000:ev.x" as never] }, check)).toEqual([]);
    expect(checkEntry({ lane: "hypothesis", from: 0, text: "x", place: "case-000:char.a" as never, entities: [], evidence: [] }, check)).toEqual(["a is not a place"]);
    expect(withoutEntry([entry("t1", 0)], "t1")).toEqual([]);
  });
});
