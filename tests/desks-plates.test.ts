import { CaseVocabulary } from "../engine/subsystems/case-vocabulary";
import { describe, expect, it } from "vitest";
import { readCaseDir, readJsonFile } from "../compiler/read-case";
import type { RawCaseFiles } from "../engine/load/case-package";
import type { EvidenceView } from "../engine/model/evidence";
import { EvidenceQuery } from "../engine/model/query";
import { formatGameTime } from "../engine/model/time";
import { openCase, type Session } from "../engine/public";
import { runQuery, type KnownEntity, type QueryContext } from "../engine/query";
import type { Command } from "../engine/runtime/commands";
import { DESKS } from "../engine/subsystems/desks";
import { SUBSYSTEMS, evidenceSpec } from "../engine/subsystems/registry";
import { bakeRaw, fileData, loadErrors, run, STANDARD_ACTIONS_PATH, toyRaw, toyRuntime, WORLD_RULES_PATH } from "./helpers";

/** Milestone 5.5: action desks, and plate states on vehicles. */

function rawOf(dir: string): RawCaseFiles {
  const { raw, errors } = readCaseDir(dir);
  if (!raw || errors.length) throw new Error(JSON.stringify(errors));
  return JSON.parse(JSON.stringify(raw)) as RawCaseFiles;
}

function open(dir: string): Session {
  const r = openCase({
    case: rawOf(dir),
    worldRules: readJsonFile(WORLD_RULES_PATH, WORLD_RULES_PATH).file!,
    actions: readJsonFile(STANDARD_ACTIONS_PATH, STANDARD_ACTIONS_PATH).file!,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.session;
}

const ACT = (action: string, rest: Partial<Extract<Command, { type: "act" }>> = {}): Command => ({ type: "act", action: `campaign:act.${action}`, citations: [], ...rest }) as Command;

describe("desks", () => {
  it("every built subsystem sits on a known desk, and desk ids are unique", () => {
    const ids = DESKS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of Object.values(SUBSYSTEMS)) expect(ids).toContain(s.desk);
  });

  it("offers carry their subsystem's desk", () => {
    const s = open("cases/case-000");
    const offers = s.offers();
    expect(offers.length).toBeGreaterThan(0);
    for (const o of offers) expect(o.desk).toBe(SUBSYSTEMS[o.subsystem]!.desk);
    expect(offers.find((o) => o.id === "campaign:act.registration_lookup")?.desk).toBe("vehicles");
  });

  it("caseInfo lists the desks the case's actions use, in display order", () => {
    expect(open("cases/case-000").caseInfo().desks.map((d) => d.label)).toEqual(["Field", "People", "Vehicles / DMV", "Cameras", "Phones & Digital", "Records", "Business & Financial", "Public"]);
    // case-002 doesn't use the media subsystem: no Public desk.
    expect(open("cases/case-002").caseInfo().desks.map((d) => d.id)).toEqual(["field", "people", "vehicles", "cameras", "phones", "records"]);
  });
});

describe("plate states: loading", () => {
  it("an authored vehicle without a plate state gets the home state", () => {
    expect(open("cases/case-000").entityCard("case-000:veh.van")?.attrs["plateState"]).toBe("OH");
    const baked = bakeRaw(rawOf("cases/case-002"));
    expect(baked.entities.get("case-002:veh.pickup")?.attrs["plateState"]).toBe("MN");
  });

  it("an authored plate state is kept", () => {
    const raw = toyRaw();
    fileData(raw, "world/entities.json").entities.find((e: { id: string }) => e.id === "case-000:veh.van").attrs.plateState = "PA";
    expect(bakeRaw(raw).entities.get("case-000:veh.van")?.attrs["plateState"]).toBe("PA");
  });

  it("rejects a state that isn't a USPS code, on a vehicle or as the home state", () => {
    const raw = toyRaw();
    fileData(raw, "world/entities.json").entities.find((e: { id: string }) => e.id === "case-000:veh.van").attrs.plateState = "Ohio";
    expect(loadErrors(raw).map((e) => e.message).join("\n")).toMatch(/USPS state code/);
    const raw2 = toyRaw();
    fileData(raw2, "manifest.json").plates = { home: "ZZ" };
    expect(loadErrors(raw2)).toContainEqual(expect.objectContaining({ path: "plates.home" }));
  });

  it("a case with vehicles needs a home state", () => {
    const raw = toyRaw();
    delete fileData(raw, "manifest.json").plates;
    expect(loadErrors(raw).map((e) => e.message).join("\n")).toMatch(/no plate states/);
  });

  it("plates are set by the setting or the case, never both", () => {
    const raw = rawOf("cases/case-001");
    (raw.manifest.data as Record<string, unknown>)["plates"] = { home: "OH" };
    expect(loadErrors(raw)).toContainEqual(expect.objectContaining({ path: "plates", message: expect.stringMatching(/plates: they are the town's/) }));
  });
});

describe("plate states: background traffic", () => {
  const withShare = bakeRaw(rawOf("cases/case-001"));
  const vehicles = withShare.generatedEntities.filter((e) => e.kind === "vehicle");

  it("gives a share of background vehicles out-of-state plates, from the listed states", () => {
    const away = vehicles.filter((v) => v.attrs["plateState"] !== "OH");
    expect(vehicles.every((v) => typeof v.attrs["plateState"] === "string")).toBe(true);
    expect(away.length).toBeGreaterThan(0);
    expect(away.length / vehicles.length).toBeGreaterThan(0.02);
    expect(away.length / vehicles.length).toBeLessThan(0.1);
    for (const v of away) expect(["IN", "KY", "MI", "PA", "WV"]).toContain(v.attrs["plateState"]);
  });

  it("changing where plates are from moves no resident's plate, body type or color", () => {
    const raw = rawOf("cases/case-001");
    delete (raw.setting!.manifest.data as { plates: { outOfState?: unknown } }).plates.outOfState;
    const homeOnly = bakeRaw(raw).generatedEntities.filter((e) => e.kind === "vehicle");
    const look = (v: (typeof vehicles)[number]) => [v.id, v.attrs["plate"], v.attrs["bodyType"], v.attrs["color"]];
    expect(homeOnly.map(look)).toEqual(vehicles.map(look));
    expect(homeOnly.every((v) => v.attrs["plateState"] === "OH")).toBe(true);
  });

  it("is deterministic", () => {
    expect(bakeRaw(rawOf("cases/case-001")).bake.hash).toBe(withShare.bake.hash);
  });
});

describe("plate states: records and queries", () => {
  const evidence = (s: ReturnType<typeof run>) => Object.values(s.player.evidence).map((e) => e.item);

  it("registration records show the state, and a lookup can filter by it", () => {
    const rt = toyRuntime();
    const oh = run(rt, [ACT("registration_lookup", { query: { plate: "TOY-001", state: "OH" } })]);
    expect(evidence(oh)).toEqual([expect.objectContaining({ subtype: "registration", data: expect.objectContaining({ plate: "TOY-001", state: "OH" }) })]);
    const pa = run(rt, [ACT("registration_lookup", { query: { plate: "TOY-001", state: "PA" } })]);
    expect(evidence(pa)).toEqual([]);
  });

  it("a plate-reader search can filter by state", () => {
    const raw = rawOf("cases/case-002");
    const rt = toyRuntime(raw);
    const search = (state: string) => run(rt, [ACT("search_plate_reads", { window: { from: -700, to: -600 }, query: { plate: "KTR-4471", state } }), { type: "wait", until: "inbox" }]);
    const reads = (state: string) => evidence(search(state)).filter((v) => v.subtype === "read");
    expect(reads("MN")).toHaveLength(1);
    expect(reads("OH")).toHaveLength(0);
  });

  it("cameras show the state only on a full plate read", () => {
    const rt = toyRuntime();
    const s = run(rt, [
      ACT("visit", { target: "case-000:loc.main_street" as never }),
      ACT("request_footage", { target: "case-000:src.main_st_camera" as never, window: { from: -480, to: -360 } }),
      { type: "wait", until: "inbox" },
    ]);
    const cars = evidence(s).filter((v) => v.subtype === "vehicle");
    expect(cars.some((v) => (v.data as { plateRead: string }).plateRead === "full")).toBe(true);
    for (const v of cars) {
      const d = v.data as { plateRead: string; state: string | null };
      if (d.plateRead === "full") expect(d.state).toMatch(/^[A-Z]{2}$/);
      else expect(d.state).toBeNull();
    }
  });
});

describe("plate states: pivots", () => {
  const car: KnownEntity = { id: "case-900:veh.car", kind: "vehicle", label: "blue sedan ABC-1234 (OH)", identifiers: [{ format: "plate", value: "ABC-1234", qualifier: "OH" }] };
  const ctx: QueryContext = {
    spec: (c, s) => evidenceSpec(new CaseVocabulary(), c, s),
    entity: (id) => (id === car.id ? car : undefined),
    placeWithParts: (id) => new Set([id]),
    formatTime: formatGameTime,
    dayOf: (t) => formatGameTime(t).split(" ")[0]!,
  };
  const read = (id: string, state: string | null): EvidenceView =>
    ({ id, acquiredAt: 600, category: "vehicles", subtype: "read", source: "case-900:src.reader", eventTime: 100, characters: [], locations: [], data: { plate: "ABC-1234", state, direction: null }, reliability: 0.98, legalBasis: "none" }) as unknown as EvidenceView;
  const partial = {
    id: "case-900:ev.cam",
    acquiredAt: 600,
    category: "cctv",
    subtype: "vehicle",
    source: "case-900:src.cam",
    eventTime: 90,
    characters: [],
    locations: [],
    data: { until: null, color: "blue", bodyType: "sedan", make: null, plate: "AB?-12?4", state: null, plateRead: "partial", direction: null },
    reliability: 0.9,
    legalBasis: "none",
  } as unknown as EvidenceView;

  it("a known vehicle matches its own state's plate and partial reads with no state, not the same plate from elsewhere", () => {
    const r = runQuery([read("case-900:ev.oh", "OH"), read("case-900:ev.pa", "PA"), partial], EvidenceQuery.parse({ involving: [car.id] }), ctx);
    expect(r.rows.map((x) => x.id).sort()).toEqual(["case-900:ev.cam", "case-900:ev.oh"]);
  });
});
