import { describe, expect, it } from "vitest";
import { loadAndBake } from "../compiler/check-case";
import { validateRun } from "../compiler/validate/run";
import type { EvidenceView } from "../engine/model/evidence";
import type { AuthorizationKind } from "../engine/model/legal";
import { assessmentOf, debriefOf, type GameState, makeRuntime, step } from "../engine/runtime/game";
import { readScript, run, V } from "./helpers";

/**
 * Case 001 with searches, entry, the lab and arrests (milestone 8f): every route in the bible's
 * evidence map, then the endings. A data test: engine tests use the toy cases.
 */

const ns = (s: string) => `case-001:${s}`;
const c = (s: string) => `campaign:${s}`;
const rt = makeRuntime(loadAndBake("cases/case-001"));
const at = (day: number, h: number, m = 0) => -1920 + day * 1440 + h * 60 + m;
const play = (name: string) => run(rt, readScript(`case-001-${name}`));
const items = (s: GameState) => Object.values(s.player.evidence).map((e) => e.item);
const suspicion = (s: GameState) => (s.world.counters as Record<string, number>)[ns("ctr.suspicion")];
const happened = (s: GameState, evt: string) => s.world.appendedEvents.find((e) => e.id === ns(`evt.${evt}`));

/** Every route down the map in one game. Searched once here, so each test is only a look at it. */
const map = play("evidence-map");
/** The facts a record supports. */
const supports = (s: GameState, v: EvidenceView): string[] => {
  const h = s.world.evidenceProvenance[v.id]!;
  const facts = h.supports ?? h.derivedFrom.flatMap((d) => rt.baked.events.find((e) => e.id === d)?.facts ?? s.world.appendedEvents.find((e) => e.id === d)?.facts ?? []);
  return facts.map((f) => f.replace(ns("fact."), ""));
};

describe("the evidence map", () => {
  type Row = [fact: string, path: string, basis: AuthorizationKind | "none", pick: (v: EvidenceView) => boolean];
  const from = (src: string, subtype: string, more: (v: EvidenceView) => boolean = () => true) => (v: EvidenceView) => v.source === src && v.subtype === subtype && more(v);
  const plate = (p: string, t: number) => (v: EvidenceView) => v.subtype === "read" && v.data["plate"] === p && v.eventTime === t;
  const said = (who: string) => from(ns(`char.${who}`), "statement");
  const PHONES = c("src.phone_company");
  const rows: Row[] = [
    ["not_voluntary", "depot camera: the hooded driver at 00:22", "none", from(c("src.depot_cam"), "person", (v) => v.eventTime === at(0, 0, 22))],
    ["not_voluntary", "the emergency ping: off at the depot", "exigent", from(PHONES, "ping")],
    ["not_voluntary", "the car: the phone in the glovebox", "exigent", from(ns("veh.daniel_car"), "item", (v) => v.data["item"] === ns("phone.daniel"))],
    ["car_staged", "Cody's plate in at 22:48", "none", plate("JPF-7240", at(-1, 22, 48))],
    ["car_staged", "Cody's plate out at 00:41", "none", plate("JPF-7240", at(0, 0, 41))],
    ["car_staged", "Cody's phone in the depot's area", "subpoena", from(PHONES, "stay", (v) => v.data["area"] === c("src.tower_depot"))],
    ["car_staged", "Cody, shown the read", "none", said("cody")],
    ["scheme", "the dispensing log", "subpoena", from(c("src.hollis_dispensing"), "dispensing")],
    ["scheme", "Erin's envelope", "consent", (v) => v.data["item"] === ns("obj.envelope")],
    ["wade_ring", "a tow truck at the drive-thru at pickup time", "consent", from(c("src.hollis_drive_thru_cam"), "vehicle")],
    ["wade_ring", "Ruth calls Pruitt Towing on Day -3 at 22:40", "subpoena", from(PHONES, "call", (v) => v.eventTime === at(-3, 22, 40))],
    ["wade_ring", "Ruth calls Pruitt Towing on Day 0 at 09:30", "subpoena", from(PHONES, "call", (v) => v.eventTime === at(0, 9, 30))],
    ["wade_ring", "Pruitt Towing's cash deposits", "subpoena", (v) => v.category === "financial" && v.subtype === "transaction"],
    ["wade_ring", "Cody's old field contact", "none", (v) => v.subtype === "field_contact"],
    ["blackmail", "Erin's envelope", "consent", (v) => v.data["item"] === ns("obj.envelope")],
    ["blackmail", "Ruth's text, from the phone company", "warrant", from(PHONES, "message")],
    ["blackmail", "Ruth's text, read on Daniel's phone", "warrant", from(ns("phone.daniel"), "message")],
    ["blackmail", "both in the store late on Day -3", "consent", from(c("src.hollis_alarm"), "entry")],
    ["abduction", "Ruth's code at 23:21", "consent", from(c("src.hollis_alarm"), "entry", (v) => v.eventTime === at(-1, 23, 21))],
    ["abduction", "Ruth's code at 23:58", "consent", from(c("src.hollis_alarm"), "entry", (v) => v.eventTime === at(-1, 23, 58))],
    ["abduction", "Ruth's car turns in from Main St", "consent", from(c("src.hollis_front_cam"), "vehicle")],
    ["abduction", "the blood, against Erin's sample", "none", (v) => v.subtype === "comparison" && v.data["item"] === ns("obj.blood_trace") && v.data["result"] === "close_relative"],
    ["abduction", "the phone-case fragment, against Daniel's phone", "none", (v) => v.subtype === "comparison" && v.data["item"] === ns("obj.phone_case_fragment") && v.data["result"] === "match"],
    ["abduction", "Daniel's phone near the store at 23:45", "subpoena", from(PHONES, "stay", (v) => v.data["area"] === c("src.tower_center"))],
    ["abduction", "Cody, asked about Daniel", "none", said("cody")],
    ["location", "Ruth's car at County Road 14 on Day 0 at 00:58", "none", plate("DWT-5619", at(0, 0, 58))],
    ["location", "Ruth's card at the feed store", "subpoena", (v) => v.subtype === "transaction" && v.eventTime === at(1, 17, 31)],
    ["location", "the propane order, for the cabin", "consent", from(c("src.propane_orders"), "order", (v) => v.data["deliverTo"] === ns("loc.kessler_cabin"))],
    ["location", "Cody, asked about Daniel", "none", said("cody")],
    ["apartment_search", "the tow truck at Linden Court at 13:58", "none", from(c("src.linden_cam"), "vehicle", (v) => v.eventTime === at(0, 13, 58))],
    ["apartment_search", "the apartment: electronics left, papers gone", "exigent", from(ns("loc.daniel_apartment"), "scene", (v) => /TV and a laptop are still here/.test(String(v.data["signs"])))],
    ["apartment_search", "Travis's truck on Route 9 at 13:50", "none", plate("LVS-2958", at(0, 13, 50))],
    ["apartment_search", "Travis calls Wade at 14:50", "subpoena", from(PHONES, "call", (v) => v.eventTime === at(0, 14, 50))],
    ["wade_threat", "Ruth's car on Route 9 the day after the confrontation", "none", from(c("src.route9_reader"), "read", (v) => v.data["plate"] === "DWT-5619")],
    ["wade_threat", "Wade calls Travis on Day 0", "subpoena", from(PHONES, "call", (v) => v.eventTime === at(0, 10, 15))],
    ["wade_threat", "Wade calls Ruth again and again", "subpoena", from(PHONES, "call", (v) => v.eventTime! >= at(2, 8))],
    ["wade_threat", "Travis behind Ruth at County Road 14", "none", from(c("src.cr14_reader"), "read", (v) => v.data["plate"] === "LVS-2958")],
    ["coercion", "Cody's old field contact", "none", (v) => v.subtype === "field_contact"],
    ["coercion", "Cody, asked about Wade", "none", said("cody")],
    ["voss_innocent", "his license", "none", (v) => v.subtype === "professional_license"],
    ["voss_innocent", "his home in Florida", "none", (v) => v.subtype === "deed"],
    ["voss_innocent", "Voss, by phone", "none", said("voss")],
    ["gary_unrelated", "Gary's shrink adjustments", "subpoena", (v) => v.subtype === "shrink_adjustment"],
  ];

  it.each(rows)("%s: %s (%s)", (fact, _path, basis, pick) => {
    const got = items(map).filter((v) => pick(v) && supports(map, v).includes(fact));
    expect(got.length).toBeGreaterThan(0);
    expect(new Set(got.map((v) => v.legalBasis))).toEqual(new Set([basis]));
    for (const v of got) expect(map.world.evidenceProvenance[v.id]!.improper).toBeUndefined();
  });

  it("the rest are records that show nothing, or only point the way", () => {
    // No ticket and no institution; savings untouched; the neighbor; a search team; the drivers' registrations.
    expect(map.player.inbox.length).toBeGreaterThan(20);
    const of = (subtype: string) => items(map).filter((v) => v.subtype === subtype);
    expect(of("ticket").map((v) => v.data["passenger"])).not.toContain("Daniel Mercer");
    expect(of("account").find((v) => v.data["type"] === "savings")!.data["balance"]).toBe(3100);
    expect(of("statement").some((v) => /tow-company jackets/.test(String(v.data["statement"])))).toBe(true);
    expect(of("building").map((v) => [v.data["building"], v.data["used"]])).toEqual([[ns("loc.kessler_cabin"), "lately"]]);
    const drivers = of("registration").filter((v) => v.data["owner"] === c("org.pruitt_towing")).flatMap((v) => v.data["listedDrivers"] as string[]);
    const patients = new Set(of("dispensing").filter((v) => v.data["prescriber"] === "Dr. Alan Voss").map((v) => v.data["patient"]));
    expect(new Set(drivers.map((d) => rt.baked.characters.get(d as never)!.name))).toEqual(patients);
    expect(of("statement").some((v) => v.source === ns("char.gary") && supports(map, v).includes("gary_fudges_shrink"))).toBe(true);
  });

  it("the log is valid", () => {
    expect(validateRun(rt.baked, map)).toEqual([]);
  });
});

describe("the way to the rescue", () => {
  it("the bible's twelve steps end in Full resolution, with Daniel found before T+48 and nothing improper", () => {
    const s = play("competent");
    expect(s.player.ended).toMatchObject({ outcome: ns("outcome.full_resolution") });
    expect(s.player.found).toMatchObject([{ who: ns("char.daniel") }]);
    expect(s.player.found[0]!.at).toBeLessThan(48 * 60);
    expect(s.player.custody.map((x) => x.who)).toEqual([ns("char.ruth"), ns("char.cody"), ns("char.wade")]);
    expect(suspicion(s)).toBe(0);
    expect(s.world.improperRequests).toEqual({});
    for (const f of ["scheme", "wade_ring", "blackmail", "abduction", "location", "not_voluntary"]) expect(items(s).some((v) => supports(s, v).includes(f)), f).toBe(true);
    expect(validateRun(rt.baked, s)).toEqual([]);
  });

  it("Ruth, shown what the neighbor saw: where the cabin is, whom the pills were for, and Full resolution", () => {
    const s = play("ruth");
    expect(s.player.ended).toMatchObject({ outcome: ns("outcome.full_resolution") });
    const [talk] = s.player.interviews.filter((i) => i.character === ns("char.ruth"));
    const answers = talk!.exchanges.map((x) => x.answer.join(" "));
    expect(answers[1]).toMatch(/quitting.*leaving town/);
    expect(answers[3]).toMatch(/^I took him/);
    const told = items(s).filter((v) => v.source === ns("char.ruth")).flatMap((v) => supports(s, v));
    expect(new Set(told)).toEqual(new Set(["abduction", "wade_threat", "not_voluntary", "location", "hiding_plan", "wade_ring", "coercion", "scheme", "blackmail"]));
    expect(s.world.improperRequests).toEqual({});
    expect(assessmentOf(rt, s)).toMatchObject({ overall: "well_supported", missing: 0 });
    expect(validateRun(rt.baked, s)).toEqual([]);
  });

  it("Daniel's wallet and keys are in Cody's pickup, for whoever gets a warrant to search it", () => {
    const TRUCK = ns("veh.cody_car");
    const start = run(rt, [{ type: "wait", minutes: 1 } as never]);
    const from: GameState = { ...start, player: { ...start.player, knownEntities: [...new Set([...start.player.knownEntities, TRUCK, c("loc.tire_shop")])].sort() as never, knownLocations: { ...start.player.knownLocations, [TRUCK]: c("loc.tire_shop") } as never, authorities: [{ subsystem: "physical", target: TRUCK, basis: "warrant", at: 0, seq: 0 }] as never } };
    const r = step(rt, from, { type: "act", action: "campaign:act.search_vehicle", target: TRUCK, authorization: "warrant", citations: [] } as never);
    if (!r.ok) throw new Error(r.errors.join());
    const found = items(r.state).filter((v) => v.source === TRUCK);
    expect(found.map((v) => [v.data["item"], v.data["condition"]])).toEqual(["keys", "wallet"].map((x) => [ns(`obj.daniel_${x}`), "Pushed under the driver's seat"]));
    for (const v of found) expect(supports(r.state, v).sort()).toEqual(["car_staged", "not_voluntary"]);
  });

  it("Erin's envelope alone is no evidence against Wade", () => {
    const env = items(map).find((v) => v.data["item"] === ns("obj.envelope"))!;
    expect(supports(map, env).sort()).toEqual(["blackmail", "scheme"]);
    // Until it is opened nobody knows what is in it, Erin included.
    expect(JSON.stringify(rt.baked.entities.get(ns("obj.envelope") as never))).not.toMatch(/dispensing|truck/);
  });

  it("a team over the woods off County Road 14 finds the cabin, and that is enough to go in", () => {
    const s = play("area-search");
    expect(s.player.ended).toMatchObject({ outcome: ns("outcome.rescued_ring_intact") });
    expect(s.world.improperRequests).toEqual({});
    expect(suspicion(s)).toBe(0);
    // The team says where it is and that it was used; not whose it is.
    const found = items(s).filter((v) => v.category === "search_ops");
    expect(JSON.stringify(found)).not.toMatch(/Ruth|Cody|Daniel|"Kessler/);
    expect(rt.baked.entities.get(ns("loc.kessler_cabin") as never)!.attrs["name"]).not.toMatch(/Kessler/);
  });

  it("the propane order and Lyle's word each get the player in, properly", () => {
    for (const name of ["propane", "lyle"]) {
      const s = play(name);
      expect(s.player.ended).toMatchObject({ outcome: ns("outcome.rescued_ring_intact") });
      expect(s.world.improperRequests).toEqual({});
      expect(validateRun(rt.baked, s)).toEqual([]);
    }
  });

  it("the car can still be searched once it is towed, at Wade's lot, and he hears of it", () => {
    const s = play("car-towed");
    expect(s.player.location).toBe(c("loc.pruitt_towing"));
    expect(suspicion(s)).toBe(1);
    expect(items(s).at(-1)!.data).toMatchObject({ item: ns("phone.daniel"), condition: "Powered off, in the glovebox" });
    expect(validateRun(rt.baked, s)).toEqual([]);
  });

  it("going into Ruth's house finds her at home at night, and nobody during a supply run", () => {
    const start = run(rt, [{ type: "act", action: "campaign:act.property_search", query: { name: "Kessler" }, citations: [] } as never]);
    const HOUSE = ns("loc.ruth_home");
    const s: GameState = { ...start, player: { ...start.player, knownEntities: [...start.player.knownEntities, ns("char.ruth")].sort() as never, authorities: [{ subsystem: "physical", target: HOUSE, basis: "warrant", at: 0, seq: 0 }] as never } };
    const enter = (day: number, h: number) => {
      const r = step(rt, run(rt, [{ type: "wait", minutes: at(day, h) - s.player.clock } as never], {}, s), { type: "act", action: "campaign:act.enter_place", target: HOUSE, authorization: "warrant", citations: [] } as never);
      if (!r.ok) throw new Error(r.errors.join());
      expect(validateRun(rt.baked, r.state)).toEqual([]);
      return { found: r.state.player.found.map((f) => f.who), notes: r.result!.notes };
    };
    expect(enter(1, 23)).toEqual({ found: [ns("char.ruth")], notes: [] });
    expect(enter(1, 17)).toEqual({ found: [], notes: [{ code: "nothing_found" }] });
  });

  it("a visit to the dock shows neither the blood nor the fragment", () => {
    const s = run(rt, [V(c("loc.hollis_drug")), V(c("loc.hollis_drug_dock"))]);
    for (const x of ["obj.blood_trace", "obj.phone_case_fragment"]) expect(s.player.knownEntities).not.toContain(ns(x));
    const r = step(rt, s, { type: "act", action: "campaign:act.search_place", target: c("loc.hollis_drug_dock"), citations: [] } as never);
    expect(r.ok).toBe(false); // the store's, so it takes Gary's consent or a warrant
  });
});

describe("arrests", () => {
  it("Wade: no strike, and Travis leaves the county; Daniel still has to be found", () => {
    const s = play("arrest-wade");
    expect(s.player.custody.map((x) => x.who)).toEqual([ns("char.wade")]);
    for (const e of ["tail_d3.cr14", "strike_drive", "strike"]) expect(happened(s, e), e).toBeUndefined();
    expect(happened(s, "travis_leaves")).toBeDefined();
    expect(happened(s, "supply_d3.care")).toBeDefined();
    expect(s.player.ended).toMatchObject({ outcome: ns("outcome.ran_out_of_time") });
    expect(validateRun(rt.baked, s)).toEqual([]);
  });

  it("on grounds that show nothing, the court says only that it isn't enough, and the strike comes as always", () => {
    const s = play("arrest-weak");
    expect(s.player.inbox.find((i) => i.kind === "request" && i.actionId === "campaign:act.arrest")).toMatchObject({ notes: [{ code: "denied", by: "court", reason: "insufficient" }] });
    expect(happened(s, "strike")!.t).toBe(3842);
    expect(s.player.ended).toMatchObject({ outcome: ns("outcome.strike") });
  });

  it("Ruth: no more supply runs, so nobody to tail and no strike; the time runs out", () => {
    const s = play("arrest-ruth");
    for (const e of ["supply_d2.care", "supply_d3.care", "tail_d3.cr14", "strike"]) expect(happened(s, e), e).toBeUndefined();
    // She had ordered the propane before the arrest, and Lyle delivers it.
    expect(happened(s, "supply_d1.propane_delivery")!.t).toBe(at(2, 10));
    expect(s.player.ended).toMatchObject({ outcome: ns("outcome.ran_out_of_time") });
    expect(validateRun(rt.baked, s)).toEqual([]);
  });

  it("Ruth, and the cabin reached only on the last night: a late rescue", () => {
    const s = play("late-rescue");
    expect(s.player.ended).toMatchObject({ outcome: ns("outcome.late_rescue") });
    expect(s.player.found[0]!.at).toBeGreaterThan(at(4, 2));
    expect(validateRun(rt.baked, s)).toEqual([]);
  });

  it("the strike can be stopped while Travis is already on the road", () => {
    const script = readScript("case-001-arrest-wade");
    const filed = script.findIndex((x) => "action" in x && x.action === "campaign:act.arrest");
    // Filed so that he is in custody after Travis set out (D3 22:47) and before he gets there (D4 00:02).
    const before = run(rt, script.slice(0, filed));
    const s = run(rt, [{ type: "wait", minutes: at(3, 19, 10) - before.player.clock } as never, script[filed]!, { type: "wait", minutes: 400 } as never], {}, before);
    expect(happened(s, "strike_drive")).toBeDefined();
    expect(happened(s, "strike")).toBeUndefined();
    expect(s.player.ended).toBeUndefined();
  });
});

describe("the report (milestone 10)", () => {
  const FILE = { type: "file_report" } as never;
  const script = readScript("case-001-competent");
  const firstFinding = script.findIndex((x) => x.type === "finding_add");
  const findings = script.filter((x) => x.type === "finding_add");
  const accuses = (who: string) => (x: (typeof findings)[number]) => x.type === "finding_add" && x.finding.sentence === "accused" && (x.finding.answers["who"] as string[])[0] === ns(who);
  /** Everything in hand and everyone arrested, before a word of the report. */
  const ready = run(rt, script.slice(0, firstFinding));
  const file = (list: readonly (typeof findings)[number][], from = ready) => run(rt, [...list, FILE], {}, from);
  const ending = (s: GameState) => s.player.ended!.outcome;

  it("the competent run proves every critical fact, with nothing missing", () => {
    const a = assessmentOf(rt, file(findings))!;
    expect(a).toMatchObject({ overall: "well_supported", missing: 0 });
    expect(a.findings.map((f) => f.grade)).toEqual(findings.map(() => "supported"));
    const critical = [...rt.baked.facts.values()].filter((f) => f.truth && f.importance === "critical").map((f) => f.id as string);
    expect(a.established).toEqual(expect.arrayContaining(critical));
  });

  it("without proof against Wade it is a rescue, and the hint points a step further without a name", () => {
    const s = file(findings.filter((x) => !accuses("char.wade")(x)));
    expect(ending(s)).toBe(ns("outcome.rescued_ring_intact"));
    const { report } = debriefOf(rt, s)!;
    expect(report).toMatchObject({ missing: 1 });
    expect(report!.hints.join(" ")).toMatch(/one step beyond/);
    expect(JSON.stringify(debriefOf(rt, s))).not.toMatch(/Wade|Pruitt|fact\.|outcome\./);
  });

  it("accusing Gary isn't borne out, and only the grade says so", () => {
    const wade = findings.find(accuses("char.wade"))!;
    const gary = { ...wade, finding: { ...(wade as { finding: object }).finding, answers: { who: [ns("char.gary")], offense: "Drug diversion" } } } as unknown as typeof wade;
    const s = file([gary]);
    expect(assessmentOf(rt, s)).toMatchObject({ overall: "not_borne_out", findings: [{ reason: "wrong" }] });
    expect(debriefOf(rt, s)!.report!.findings).toEqual([{ id: "f1", grade: "unsupported" }]);
  });

  it("the log Gary had no say over can't prove the scheme, whoever is accused", () => {
    const s = play("gary-offer");
    const log = items(s).filter((v) => supports(s, v).includes("scheme")).slice(-2).map((v) => v.id);
    const known = { ...s, player: { ...s.player, knownEntities: [...new Set([...s.player.knownEntities, ns("char.ruth")])].sort() as never } };
    const filed = run(rt, [{ type: "finding_add", finding: { sentence: "accused", answers: { who: [ns("char.ruth")], offense: "Drug diversion" }, evidence: log, inReport: true } } as never, FILE], {}, known);
    expect(assessmentOf(rt, filed)).toMatchObject({ overall: "luck", findings: [{ reason: "improper" }] });
    expect(debriefOf(rt, filed)!.report!.hints[0]).toMatch(/without the authority/);
  });

  it("no ticket and no use of his cards show together that Daniel didn't just leave, and neither does alone", () => {
    const s = play("daniel");
    const filed = (checks: number[]) => assessmentOf(rt, run(rt, [{ type: "finding_add", finding: { sentence: "went_missing", answers: { who: [ns("char.daniel")], how: "not_by_choice" }, checks, inReport: true } } as never, FILE], {}, s))!;
    for (const check of [0, 2]) expect(filed([check])).toMatchObject({ established: [], findings: [{ reason: "only_points" }] });
    expect(filed([0, 2]).established).toEqual([ns("fact.not_voluntary")]);
  });

  it("calls, or calls and the dispensing log, don't convict Wade: it takes a third kind of record", () => {
    const wade = findings.find(accuses("char.wade"))!;
    const all = (wade as unknown as { finding: { evidence: string[] } }).finding.evidence;
    const kind = (id: string) => items(ready).find((v) => v.id === id)!.category as string;
    const citing = (kinds: string[]) => assessmentOf(rt, file([{ ...wade, finding: { ...(wade as { finding: object }).finding, evidence: all.filter((e) => kinds.includes(kind(e))) } } as unknown as typeof wade]))!;
    expect(new Set(all.map(kind))).toEqual(new Set(["business_records", "phone", "police_records"]));
    expect(citing(["phone", "business_records"])).toMatchObject({ established: [], findings: [{ reason: "only_points" }] });
    expect(citing(["phone", "business_records", "police_records"]).established).toEqual([ns("fact.wade_ring")]);
  });

  it("once found, Daniel is in hospital and can't be interviewed, and nobody comes for him", () => {
    const s = run(rt, [{ type: "act", action: "campaign:act.check_institutions", target: ns("char.daniel"), citations: [] } as never], {}, ready);
    expect(items(s).find((v) => v.category === "institutional")).toBeDefined();
    const talk = step(rt, s, { type: "act", action: "campaign:act.interview", target: ns("char.daniel"), citations: [] } as never);
    expect(talk.ok && talk.result?.code).toBe("unreachable");
    expect(talk.state.player.interviews).toHaveLength(s.player.interviews.length);
    const filed = play("deed");
    for (const e of ["supply_d1.care", "supply_d2.care", "supply_d3.care", "tail_d2.cr14", "tail_d3.cr14", "strike_drive", "strike"]) expect(happened(filed, e), e).toBeUndefined();
    expect(happened(filed, "daniel_in_hospital")).toBeDefined();
    expect(ending(filed)).toBe(ns("outcome.rescued_ring_intact"));
  });

  it("found during a supply run: what was going to happen at the cabin doesn't", () => {
    const deed = readScript("case-001-deed").slice(0, -2);
    const enter = deed.at(-1)!;
    const before = run(rt, deed.slice(0, -1));
    // Ruth sets out at 16:30 and would be at the cabin from 18:05.
    const s = run(rt, [{ type: "wait", minutes: at(1, 16, 45) - before.player.clock } as never, enter, FILE], {}, before);
    expect(happened(s, "supply_d1.trip_out")).toBeDefined();
    expect(happened(s, "supply_d1.care")).toBeUndefined();
    expect(validateRun(rt.baked, s)).toEqual([]);
  });
});
