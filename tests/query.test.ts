import { describe, expect, it } from "vitest";
import type { EvidenceView } from "../engine/model/evidence";
import type { EntityKind } from "../engine/model/ids";
import { EvidenceQuery, type EvidenceQueryInput } from "../engine/model/query";
import { formatGameTime } from "../engine/model/time";
import { groupBy, identifierMatch, nearby, runQuery, type KnownEntity, type QueryContext } from "../engine/query";
import { step } from "../engine/runtime/game";
import { gameHash } from "../engine/runtime/game";
import { CaseVocabulary } from "../engine/subsystems/case-vocabulary";
import { evidenceSpec } from "../engine/subsystems/registry";
import { run, toyRuntime } from "./helpers";

/**
 * The evidence query engine (milestone 5), on hand-made records: neutral names, no case data.
 * Session-level behavior (what a real game hands the UI) is in session.test.ts.
 */

const ent = (id: string, kind: EntityKind, label: string, plate?: string): KnownEntity => ({
  id,
  kind,
  label,
  identifiers: plate ? [{ format: "plate", value: plate }] : [],
});

const KNOWN = new Map<string, KnownEntity>(
  [
    ent("case-900:src.cam", "source", "Corner camera"),
    ent("case-900:src.reader", "source", "Bridge reader"),
    ent("case-900:src.reader2", "source", "Hill reader"),
    ent("case-900:src.registry", "source", "Registry"),
    ent("case-900:loc.store", "location", "Store"),
    ent("case-900:loc.store_back", "location", "Store back room"),
    ent("case-900:loc.bridge", "location", "Bridge"),
    ent("case-900:loc.hill", "location", "Hill"),
    ent("case-900:char.ann", "character", "Ann Example"),
    ent("case-900:org.firm", "organization", "Example Firm"),
    ent("case-900:veh.car", "vehicle", "blue sedan ABC-1234", "ABC-1234"),
  ].map((e) => [e.id, e]),
);
const PARTS: Record<string, string[]> = { "case-900:loc.store": ["case-900:loc.store", "case-900:loc.store_back"] };

const ctx: QueryContext = {
  spec: (c, s) => evidenceSpec(new CaseVocabulary(), c, s),
  entity: (id) => KNOWN.get(id),
  placeWithParts: (id) => new Set(PARTS[id] ?? [id]),
  formatTime: formatGameTime,
  dayOf: (t) => formatGameTime(t).split(" ")[0]!,
};

let n = 0;
function rec(over: Partial<EvidenceView> & Pick<EvidenceView, "category" | "subtype" | "source">): EvidenceView {
  n++;
  return { id: `case-900:ev.${String(n).padStart(2, "0")}`, acquiredAt: 600, characters: [], locations: [], data: {}, reliability: 0.95, legalBasis: "none", ...over } as EvidenceView;
}

const camCar = rec({ category: "cctv", subtype: "vehicle", source: "case-900:src.cam", eventTime: 100, locations: ["case-900:loc.store"], data: { until: null, color: "blue", bodyType: "sedan", make: null, plate: "AB?-12?4", plateRead: "partial", direction: "north_bound" } } as never);
const camOther = rec({ category: "cctv", subtype: "vehicle", source: "case-900:src.cam", eventTime: 104, locations: ["case-900:loc.store"], data: { until: null, color: "white", bodyType: "van", make: null, plate: "XY?-99?9", plateRead: "partial", direction: null } } as never);
const camAnn = rec({ category: "cctv", subtype: "person", source: "case-900:src.cam", eventTime: 110, locations: ["case-900:loc.store_back"], characters: ["case-900:char.ann"], data: { until: null, height: "short", build: "medium", face: "clear", name: "Ann Example" } } as never);
const readCar = rec({ category: "vehicles", subtype: "read", source: "case-900:src.reader", eventTime: 130, locations: ["case-900:loc.bridge"], data: { plate: "ABC-1234", direction: null } } as never);
const readCar2 = rec({ category: "vehicles", subtype: "read", source: "case-900:src.reader2", eventTime: 1600, locations: ["case-900:loc.hill"], data: { plate: "ABC-1234", direction: null } } as never);
const readOther = rec({ category: "vehicles", subtype: "read", source: "case-900:src.reader", eventTime: 135, locations: ["case-900:loc.bridge"], data: { plate: "QQQ-0001", direction: null } } as never);
const reg = rec({ category: "vehicles", subtype: "registration", source: "case-900:src.registry", eventTime: -5000, characters: ["case-900:char.ann"], data: { plate: "ABC-1234", make: "Example", color: "blue", bodyType: "sedan", owner: "case-900:org.firm", ownerKind: "organization", listedDrivers: ["case-900:char.ann"], since: -5000 } } as never);
const ALL = [camCar, camOther, camAnn, readCar, readCar2, readOther, reg];
const ids = (r: { rows: { id: string }[] }) => r.rows.map((x) => x.id);
const Q = (q: EvidenceQueryInput) => EvidenceQuery.parse(q);

describe("plate identifiers", () => {
  it("matches full reads exactly and partial reads as 'could be'", () => {
    expect(identifierMatch("plate", "ABC-1234", "abc-1234")).toEqual({ partial: false });
    expect(identifierMatch("plate", "ABC 1234", "ABC1234")).toEqual({ partial: false });
    expect(identifierMatch("plate", "AB?-12?4", "ABC-1234")).toEqual({ partial: true });
    expect(identifierMatch("plate", "AB?-12?4", "ABD-1294")).toEqual({ partial: true });
    expect(identifierMatch("plate", "AB?-12?4", "ABC-1235")).toBeUndefined();
    expect(identifierMatch("plate", "ABC-1234", "AB?-1*")).toEqual({ partial: false });
    expect(identifierMatch("plate", "ABC-1234", "X*")).toBeUndefined();
  });
});

describe("runQuery", () => {
  it("returns every record, sorted by event time, with no filters", () => {
    const r = runQuery(ALL, Q({}), ctx);
    expect(ids(r)).toEqual([reg, camCar, camOther, camAnn, readCar, readOther, readCar2].map((v) => v.id));
    expect(r.total).toBe(7);
  });

  it("filters by kind, source, window and place (places include their known parts)", () => {
    expect(ids(runQuery(ALL, Q({ kinds: [{ category: "vehicles", subtype: "read" }] }), ctx))).toEqual([readCar.id, readOther.id, readCar2.id]);
    expect(ids(runQuery(ALL, Q({ sources: ["case-900:src.cam"] }), ctx))).toEqual([camCar.id, camOther.id, camAnn.id]);
    expect(ids(runQuery(ALL, Q({ window: { from: 104, to: 130 } }), ctx))).toEqual([camOther.id, camAnn.id, readCar.id]);
    expect(ids(runQuery(ALL, Q({ places: ["case-900:loc.store"] }), ctx))).toEqual([camCar.id, camOther.id, camAnn.id]);
    expect(ids(runQuery(ALL, Q({ places: ["case-900:loc.store_back"] }), ctx))).toEqual([camAnn.id]);
    // An empty list filters nothing.
    expect(runQuery(ALL, Q({ sources: [], kinds: [] }), ctx).rows).toHaveLength(7);
  });

  it("searches the text the player sees: labels, formatted times, every word", () => {
    expect(ids(runQuery(ALL, Q({ text: "example firm" }), ctx))).toEqual([reg.id]);
    expect(ids(runQuery(ALL, Q({ text: "Bridge QQQ" }), ctx))).toEqual([readOther.id]);
    expect(ids(runQuery(ALL, Q({ text: "north bound" }), ctx))).toEqual([camCar.id]);
    expect(ids(runQuery(ALL, Q({ text: formatGameTime(1600) }), ctx))).toEqual([readCar2.id]);
    // Ids aren't text the player sees.
    expect(runQuery(ALL, Q({ text: "case-900:org.firm" }), ctx).rows).toHaveLength(0);
  });

  it("filters a column across every kind that has it; a plate pattern fits partial reads", () => {
    expect(ids(runQuery(ALL, Q({ fields: [{ key: "plate", op: "plate", value: "ABC-1234" }] }), ctx))).toEqual([reg.id, camCar.id, readCar.id, readCar2.id]);
    expect(ids(runQuery(ALL, Q({ fields: [{ key: "color", op: "eq", value: "Blue" }] }), ctx))).toEqual([reg.id, camCar.id]);
    expect(ids(runQuery(ALL, Q({ fields: [{ key: "owner", op: "contains", value: "firm" }] }), ctx))).toEqual([reg.id]);
  });

  it("pivots on an entity and says how each record involves it", () => {
    const car = runQuery(ALL, Q({ involving: ["case-900:veh.car"] }), ctx);
    expect(car.rows).toEqual([
      { id: reg.id, matches: [{ entity: "case-900:veh.car", via: "plate", column: "plate" }] },
      { id: camCar.id, matches: [{ entity: "case-900:veh.car", via: "plate", column: "plate", partial: true }] },
      { id: readCar.id, matches: [{ entity: "case-900:veh.car", via: "plate", column: "plate" }] },
      { id: readCar2.id, matches: [{ entity: "case-900:veh.car", via: "plate", column: "plate" }] },
    ]);
    const ann = runQuery(ALL, Q({ involving: ["case-900:char.ann"] }), ctx);
    expect(ann.rows.map((r) => [r.id, r.matches.map((m) => m.via)])).toEqual([
      [reg.id, ["person", "named"]],
      [camAnn.id, ["person"]],
    ]);
    expect(ids(runQuery(ALL, Q({ involving: ["case-900:org.firm"] }), ctx))).toEqual([reg.id]);
    expect(ids(runQuery(ALL, Q({ involving: ["case-900:src.reader"] }), ctx))).toEqual([readCar.id, readOther.id]);
    expect(ids(runQuery(ALL, Q({ involving: ["case-900:loc.store"] }), ctx))).toEqual([camCar.id, camOther.id, camAnn.id]);
  });

  it("an id the player doesn't know matches nothing", () => {
    const r = runQuery(ALL, Q({ involving: ["case-900:veh.secret"], sources: ["case-900:src.hidden"] }), ctx);
    expect(r.rows).toEqual([]);
    expect(r.unknown).toEqual(["case-900:src.hidden", "case-900:veh.secret"]);
  });

  it("sorts by any column; records without the value go last either way; ties stay in a fixed order", () => {
    const byPlate = ids(runQuery(ALL, Q({ sort: { key: "plate", dir: -1 } }), ctx));
    expect(byPlate.slice(0, 1)).toEqual([camOther.id]);
    expect(byPlate.at(-1)).toBe(camAnn.id);
    const asc = ids(runQuery(ALL, Q({ sort: { key: "plate", dir: 1 } }), ctx));
    expect(asc.at(-1)).toBe(camAnn.id);
    // Three records read ABC-1234: they stay in time order.
    expect(asc.filter((id) => [reg.id, readCar.id, readCar2.id].includes(id as never))).toEqual([reg.id, readCar.id, readCar2.id]);
  });
});

describe("groupBy", () => {
  it("counts records per value, with their sources and first and last times", () => {
    const reads = ALL.filter((v) => v.subtype === "read");
    expect(groupBy(reads, "plate", ctx)).toEqual([
      { value: "ABC-1234", count: 2, sources: ["Bridge reader", "Hill reader"], first: 130, last: 1600, ids: [readCar.id, readCar2.id] },
      { value: "QQQ-0001", count: 1, sources: ["Bridge reader"], first: 135, last: 135, ids: [readOther.id] },
    ]);
  });

  it("counts a record under each of its values, and under — when it has none", () => {
    const people = groupBy(ALL, "@person", ctx);
    expect(people.map((g) => [g.value, g.count])).toEqual([
      ["Ann Example", 2],
      ["—", 5],
    ]);
    // Days and times group in time order, not text order.
    expect(groupBy(ALL, "@day", ctx).map((g) => [g.value, g.count])).toEqual([
      ["T-3d", 1],
      ["T+0d", 5],
      ["T+1d", 1],
    ]);
  });
});

describe("nearby", () => {
  it("lists records at the same place (counting parts) within the span, in time order", () => {
    expect(nearby(camCar, ALL, 10, "place", ctx)).toEqual([
      { id: camOther.id, offset: 4 },
      { id: camAnn.id, offset: 10 },
    ]);
    expect(nearby(camCar, ALL, 5, "place", ctx)).toEqual([{ id: camOther.id, offset: 4 }]);
    // From the back room, the store's records count as the same place.
    expect(nearby(camAnn, ALL, 10, "place", ctx).map((r) => r.id)).toEqual([camCar.id, camOther.id]);
  });

  it("or from the same source", () => {
    expect(nearby(readCar, ALL, 30, "source", ctx)).toEqual([{ id: readOther.id, offset: 5 }]);
    expect(nearby(readCar, ALL, 30, "place", ctx).map((r) => r.id)).toEqual([readOther.id]);
  });
});

describe("records never name entities the player doesn't know", () => {
  it("a resolver that names an unknown entity is an engine error", () => {
    const rt = toyRuntime(undefined, {
      registration_lookup: () => ({
        evidence: [
          {
            view: { category: "vehicles", subtype: "registration", source: "case-000:src.vehicle_registry", eventTime: 0, characters: [], locations: [], data: { plate: "TOY-001", state: "OH", make: null, color: null, bodyType: null, owner: "case-000:org.bakery", ownerKind: "organization", listedDrivers: ["case-000:char.neighbor"], since: 0 }, reliability: 1 },
            derivedFrom: ["case-000:evt.gen.registration.case_000.van"],
            relevance: "background",
          },
        ],
        reveals: ["case-000:src.vehicle_registry", "case-000:org.bakery"],
      }) as never,
    });
    expect(() => step(rt, run(rt, []), { type: "act", action: "campaign:act.registration_lookup", citations: [], query: { plate: "TOY-001" } } as never)).toThrow(/naming entities the player doesn't know: case-000:char.neighbor/);
  });
});

describe("saved filters (workspace commands)", () => {
  const rt = toyRuntime();
  it("save and delete without time passing or an action log entry, deterministically", () => {
    const s0 = run(rt, []);
    const a = step(rt, s0, { type: "save_query", name: "Van", query: { involving: ["case-000:veh.van"] } } as never);
    const b = step(rt, s0, { type: "save_query", name: "Van", query: { involving: ["case-000:veh.van"] } } as never);
    if (!a.ok || !b.ok) throw new Error("save failed");
    expect(a.state.player.savedQueries).toEqual([{ id: "q1", name: "Van", query: { involving: ["case-000:veh.van"] } }]);
    expect(a.state.player.clock).toBe(s0.player.clock);
    expect(a.state.player.log).toEqual(s0.player.log);
    expect(gameHash(a.state)).toBe(gameHash(b.state));
    expect(gameHash(a.state)).not.toBe(gameHash(s0));
    const c = step(rt, a.state, { type: "save_query", name: "Mornings", query: { window: { from: 0, to: 600 } } } as never);
    if (!c.ok) throw new Error("save failed");
    const d = step(rt, c.state, { type: "delete_query", id: "q1" } as never);
    if (!d.ok) throw new Error("delete failed");
    expect(d.state.player.savedQueries.map((q) => q.id)).toEqual(["q2"]);
    expect(step(rt, d.state, { type: "delete_query", id: "q9" } as never)).toMatchObject({ ok: false, errors: [expect.stringMatching(/No saved filter "q9"/)] });
    expect(step(rt, s0, { type: "save_query", name: " ", query: {} } as never).ok).toBe(false);
  });
});
