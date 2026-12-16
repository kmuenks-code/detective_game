import { describe, expect, it } from "vitest";
import type { RawCaseFiles } from "../engine/load/case-package";
import type { EvidenceView } from "../engine/model/evidence";
import type { EvId } from "../engine/model/ids";
import { step, type GameState } from "../engine/runtime/game";
import { PlatePattern, platePattern, plateMatches } from "../engine/subsystems/common";
import { bakeRaw, fileData, loadErrors, run, toyRaw, toyRuntime, V, requests } from "./helpers";

/** Plate readers and registrations (vehicles subsystem), on the toy case. */

const NS = "case-000";
const MAIN = `${NS}:loc.main_street`;
const READER = `${NS}:src.main_st_reader`;
const VAN = `${NS}:veh.van`;
const BAKERY = `${NS}:org.bakery`;
const REGISTRY = `${NS}:src.vehicle_registry`;

/** The toy case with a plate reader on Main Street. */
function withReader(): RawCaseFiles {
  const raw = toyRaw();
  fileData(raw, "world/entities.json").entities.push({ id: READER, kind: "source", attrs: { sourceType: "plate_reader" }, links: [{ rel: "covers", to: MAIN }] });
  return raw;
}
const act = (action: string, extra: Record<string, unknown> = {}) => ({ type: "act", action: `campaign:act.${action}`, citations: [], ...extra }) as never;
const inboxItems = (s: GameState): EvidenceView[] => requests(s).flatMap((i) => i.evidence.map((id) => s.player.evidence[id]!.item));
const resultItems = (s: GameState, evidence: readonly string[]) => evidence.map((id) => s.player.evidence[id as EvId]!.item);

describe("plate patterns", () => {
  it("? is one character, * any run; case and spaces don't matter", () => {
    const m = (p: string, plate: string) => plateMatches(platePattern(p), plate);
    expect(m("K?R-44?1", "KTR-4471")).toBe(true);
    expect(m("K?R-44?1", "KTR-5471")).toBe(false);
    expect(m("ktr 4471", "KTR-4471")).toBe(false); // a space is not a dash
    expect(m("ktr-4471", "KTR-4471")).toBe(true);
    expect(m("*4471", "KTR-4471")).toBe(true);
    expect(m("KT*", "KTR-4471")).toBe(true);
    expect(m("KT", "KTR-4471")).toBe(false); // whole plate, not a substring
  });

  it("needs at least two known characters", () => {
    expect(PlatePattern.safeParse("*-*").success).toBe(false);
    expect(PlatePattern.safeParse("K*").success).toBe(false);
    expect(PlatePattern.safeParse("K*1").success).toBe(true);
    expect(PlatePattern.safeParse("KTR;4471").success).toBe(false);
  });
});

describe("plate readers", () => {
  const rt = toyRuntime(withReader());

  it("a pull lists every plate the reader read in the window, with no legal process", () => {
    const s = run(rt, [V(MAIN), act("pull_plate_reads", { target: READER, window: { from: -420, to: -400 } }), { type: "wait", until: "inbox" }]);
    const reads = inboxItems(s);
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every((v) => v.subtype === "read" && v.source === READER && v.legalBasis === "none")).toBe(true);
    expect(reads.find((v) => v.data["plate"] === "TOY-001")).toMatchObject({ eventTime: -409, data: { direction: "east" } });
    expect(requests(s)[0]!.at - s.player.log[1]!.at).toBe(60); // requestTimes.plate_reader
    // Reads are in time order; a read identifies its vehicle (hidden).
    const times = reads.map((v) => v.eventTime!);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    const van = reads.find((v) => v.data["plate"] === "TOY-001")!;
    expect(s.world.evidenceProvenance[van.id]!.identifies).toEqual([VAN]);
  });

  it("a search needs no known reader, finds matching plates and reveals the readers that hit", () => {
    const s = run(rt, [act("search_plate_reads", { window: { from: -1440, to: 0 }, query: { plate: "TOY-0?1" } }), { type: "wait", until: "inbox" }]);
    expect(inboxItems(s).map((v) => [v.source, v.eventTime, v.data["plate"]])).toEqual([[READER, -409, "TOY-001"]]);
    expect(s.player.knownEntities).toContain(READER);
  });

  it("a search with no hits says so and reveals nothing", () => {
    const s = run(rt, [act("search_plate_reads", { window: { from: -1440, to: 0 }, query: { plate: "ZZZ-99*" } }), { type: "wait", until: "inbox" }]);
    expect(requests(s)[0]).toMatchObject({ evidence: [], notes: [{ code: "no_records" }] });
    expect(s.player.knownEntities).not.toContain(READER);
  });
});

describe("registration", () => {
  const rt = toyRuntime();

  it("is derived at bake from registered_to links, as background events", () => {
    const b = bakeRaw();
    const reg = b.events.filter((e) => e.type === "vehicle_registration");
    expect(reg.length).toBe(b.generatedEntities.filter((e) => e.kind === "vehicle").length + 1);
    expect(reg.find((e) => e.actors[0] === VAN)).toMatchObject({ id: `${NS}:evt.gen.registration.case_000.van`, actors: [VAN, BAKERY], t: -525600, tags: ["background"] });
    expect(b.origins.get(`${NS}:evt.gen.registration.case_000.van`)?.file).toBe("world/entities.json");
  });

  it("an authored registration event replaces the derived one (and can carry facts)", () => {
    const raw = toyRaw();
    fileData(raw, "truth/events.json").events.push({ id: `${NS}:evt.van_registered`, t: -20000, type: "vehicle_registration", actors: [VAN, BAKERY], tags: ["core"], facts: [`${NS}:fact.employee_took_van`] });
    const reg = bakeRaw(raw).events.filter((e) => e.type === "vehicle_registration" && e.actors[0] === VAN);
    expect(reg.map((e) => e.id)).toEqual([`${NS}:evt.van_registered`]);
  });

  it("a lookup by plate returns the registration and reveals vehicle and owner", () => {
    const r = step(rt, run(rt, []), act("registration_lookup", { query: { plate: "TOY-001" } }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [reg] = resultItems(r.state, r.result!.evidence);
    expect(reg).toMatchObject({ subtype: "registration", source: REGISTRY, characters: [], data: { plate: "TOY-001", owner: BAKERY, ownerKind: "organization", bodyType: "van", listedDrivers: [] } });
    expect(r.state.world.evidenceProvenance[reg!.id]!.identifies).toEqual([VAN, BAKERY]);
    expect(r.state.player.knownEntities).toEqual(expect.arrayContaining([REGISTRY, VAN, BAKERY]));
    expect(r.state.player.clock).toBe(10); // actionTimes.registration_lookup, no processing wait
  });

  it("a lookup by description needs a plate or a make", () => {
    const r = step(rt, run(rt, []), act("registration_lookup", { query: { color: "white" } }));
    expect(r.ok).toBe(false);
  });

  it("lists vehicles by owner, generated owners included", () => {
    const s = run(rt, [act("vehicles_by_owner", { target: BAKERY })]);
    expect(resultItems(s, Object.keys(s.player.evidence)).map((v) => v.data["plate"])).toEqual(["TOY-001"]);
    // A background owner is named, and found by name.
    const b = rt.baked;
    const veh = b.generatedEntities.find((e) => e.kind === "vehicle")!;
    const look = step(rt, run(rt, []), act("registration_lookup", { query: { plate: veh.attrs["plate"] } }));
    if (!look.ok) throw new Error(look.errors.join());
    const reg = resultItems(look.state, look.result!.evidence)[0]!;
    expect(reg.data["ownerKind"]).toBe("person");
    expect(reg.characters).toEqual([veh.links[0]!.to]);
    expect(look.state.player.knownEntities).toContain(veh.links[0]!.to);
  });

  it("lists a fleet vehicle's listed drivers, and finds it by a listed driver", () => {
    const raw = toyRaw();
    const EMPLOYEE = `${NS}:char.employee`;
    fileData(raw, "world/entities.json").entities.find((e: { id: string }) => e.id === VAN).links.push({ rel: "listed_driver", to: EMPLOYEE });
    const rt2 = toyRuntime(raw);
    expect(rt2.baked.events.find((e) => e.type === "vehicle_registration" && e.actors[0] === VAN)!.actors).toEqual([VAN, BAKERY, EMPLOYEE]);
    const s = run(rt2, [act("vehicles_by_owner", { target: EMPLOYEE })]);
    const regs = resultItems(s, Object.keys(s.player.evidence));
    expect(regs).toHaveLength(1);
    expect(regs[0]).toMatchObject({ characters: [EMPLOYEE], data: { plate: "TOY-001", owner: BAKERY, ownerKind: "organization", listedDrivers: [EMPLOYEE] } });
    // Without the link, the employee has no vehicles on record.
    const none = run(rt, [act("vehicles_by_owner", { target: EMPLOYEE })]);
    expect(none.player.inbox.length + Object.keys(none.player.evidence).length).toBe(0);
  });

  it("needs exactly one vehicle registry when vehicles are registered", () => {
    const none = toyRaw();
    const ents = fileData(none, "world/entities.json").entities;
    ents.splice(ents.findIndex((e: { id: string }) => e.id === REGISTRY), 1);
    expect(loadErrors(none)).toContainEqual(expect.objectContaining({ file: "world/entities.json", message: expect.stringMatching(/there is no vehicle registry/) }));
    const two = toyRaw();
    fileData(two, "world/entities.json").entities.push({ id: `${NS}:src.second_registry`, kind: "source", attrs: { sourceType: "vehicle_registry" } });
    expect(loadErrors(two)).toContainEqual(expect.objectContaining({ message: expect.stringMatching(/already a vehicle registry/) }));
  });

  it("a registration dated after the lookup isn't on record yet", () => {
    const raw = toyRaw();
    const van = fileData(raw, "world/entities.json").entities.find((e: { id: string }) => e.id === VAN);
    van.attrs.registeredSince = 600;
    const r2 = toyRuntime(raw);
    const r = step(r2, run(r2, []), act("registration_lookup", { query: { plate: "TOY-001" } }));
    if (!r.ok) throw new Error(r.errors.join());
    expect(r.result).toMatchObject({ evidence: [], notes: [{ code: "no_records" }] });
  });
});
