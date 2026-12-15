import { describe, expect, it } from "vitest";
import { checkCase, loadAndBake } from "../compiler/check-case";
import { findCopresence } from "../compiler/validate/copresence";
import { baselineRun, validateRun, withRunEvents } from "../compiler/validate/run";
import { heightBand } from "../engine/model/person";
import { makeRuntime } from "../engine/runtime/game";
import type { Command } from "../engine/runtime/commands";
import type { GameState } from "../engine/runtime/game";
import { Session } from "../engine/session";
import { readScript, run, V } from "./helpers";

/**
 * Case 001 as data (milestone 3b): the bible's ground truth must load, bake and validate on any
 * seed, and its threat clock must play out as the bible describes. A data test, not an engine
 * fixture: engine tests use case-000.
 */

const CASE_DIR = "cases/case-001";
const ns = (s: string) => `case-001:${s}`;
const STRIKE = ns("outcome.strike");

describe("case 001 (truth stress test)", () => {
  const baked = loadAndBake(CASE_DIR);

  it("loads with the Bellwether setting, bakes and validates clean on its seed and five others", () => {
    const report = checkCase(CASE_DIR, undefined, { seeds: 5 });
    expect(report.errors, report.text).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(baked.setting?.id).toBe("bellwether");
  });

  it("expands the scheme into about two forged fills a week for 14 months", () => {
    const fills = baked.events.filter((e) => e.id.startsWith(ns("evt.forged_fill.s")));
    expect(fills.length).toBe(118);
    // Every fill has its pickup, Route 9 pass and next-day deposit.
    for (const tpl of ["evt.forged_pickup.s", "evt.forged_pickup_route9.s", "evt.pruitt_cash_deposit.s"]) {
      expect(baked.events.filter((e) => e.id.startsWith(ns(tpl))).length).toBe(118);
    }
  });

  it("keeps the lie budget to the four lies told to the player", () => {
    const lies = [...baked.characters.values()].flatMap((c) => c.knowledge.filter((k) => k.disclosure.lieWith));
    expect(lies).toHaveLength(4);
  });

  it("has no unreviewed co-presence in the baseline run", () => {
    expect(findCopresence(withRunEvents(baked, baselineRun(baked)))).toEqual([]);
  });

  const play = (script: string) => {
    const rt = makeRuntime(baked);
    const s = run(rt, readScript(script));
    expect(validateRun(baked, s)).toEqual([]);
    const fired = new Set<string>(s.world.firedRules.map((r) => r.id));
    const suspicion = (s.world.counters as Record<string, number>)[ns("ctr.suspicion")];
    return { s, fired, suspicion };
  };

  it("idle: Stage 1 at T+24, tail on the Day 3 run, strike about T+64", () => {
    const { s, fired } = play("case-001-idle");
    expect(s.player.ended).toMatchObject({ at: 3842, outcome: STRIKE });
    expect(fired.has(ns("rule.tail_day3"))).toBe(true);
    expect(fired.has(ns("rule.tail_day2"))).toBe(false);
    expect(fired.has(ns("rule.lyle_tip"))).toBe(false);
  });

  it("loud: an early appeal brings Stage 1 at once, the Day 2 tail, Lyle's tip and a strike about T+40", () => {
    const { s, fired, suspicion } = play("case-001-loud");
    expect(s.player.ended).toMatchObject({ at: 2402, outcome: STRIKE });
    expect(fired.has(ns("rule.tail_day2"))).toBe(true);
    expect(fired.has(ns("rule.lyle_tip"))).toBe(true);
    expect(suspicion).toBe(2);
  });

  it("quiet: nothing alarms Wade, so the default clock runs (the cabin can't be reached before milestone 8)", () => {
    const { s, suspicion } = play("case-001-quiet");
    expect(suspicion).toBe(0);
    expect(s.player.ended).toMatchObject({ at: 3842, outcome: STRIKE });
  });
});

describe("case 001: camera, plate-reader and registration paths (milestone 4)", () => {
  const baked = loadAndBake(CASE_DIR);
  const rt = makeRuntime(baked);
  /** Start as a player who has already learned of these (earlier steps of a real run). */
  const knowing = (...ids: string[]): GameState => {
    const s0 = run(rt, []);
    return { ...s0, player: { ...s0.player, knownEntities: [...s0.player.knownEntities, ...ids] as never } };
  };
  const act = (action: string, extra: Record<string, unknown> = {}): Command => ({ type: "act", action: `campaign:act.${action}`, citations: [], ...extra }) as never;
  const footage = (src: string, from: number, to: number): Command => act("request_footage", { target: src, window: { from, to }, authorization: "subpoena" });
  const held = (s: GameState) => s.player.inbox.flatMap((i) => i.evidence.map((id) => s.player.evidence[id]!.item));
  // Game time: T0 is D1 08:00, so D0 00:00 is -1920.
  const at = (day: number, h: number, m = 0) => -1920 + day * 1440 + h * 60 + m;

  it("depot CCTV: the hooded driver is one record, average height, heavy, face hidden, unnamed", () => {
    const s = run(rt, [V("campaign:loc.bus_depot_lot"), footage("campaign:src.depot_cam", at(0, 0, 15), at(0, 0, 30)), { type: "wait", until: "inbox" }], {}, knowing("campaign:loc.bus_depot_lot", ns("char.cody")));
    const people = held(s).filter((v) => v.subtype === "person");
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ eventTime: at(0, 0, 22), characters: [], data: { height: "average", build: "heavy", face: "hidden", name: null } });
    expect([...s.world.evidenceProvenance[people[0]!.id]!.derivedFrom].sort()).toEqual([ns("evt.cody_walks_to_car"), ns("evt.hooded_driver")]);
  });

  it("licenses: the driver's height and build fit Cody and Gary alike, and neither Daniel nor Travis", () => {
    const read = (who: string) => {
      const s = run(rt, [act("license_lookup", { target: ns(who) })], {}, knowing(ns(who)));
      const v = Object.values(s.player.evidence).map((e) => e.item).find((x) => x.subtype === "license")!;
      return `${heightBand(v.data["heightCm"] as number)} ${v.data["build"]}`;
    };
    expect(["char.cody", "char.gary", "char.daniel", "char.travis"].map(read)).toEqual(["average heavy", "average heavy", "tall slight", "tall heavy"]);
  });

  it("Linden Court CCTV: the neighbor beside the tow driver doesn't look like the depot driver", () => {
    const s = run(rt, [V("campaign:loc.linden_court"), footage("campaign:src.linden_cam", at(0, 13, 50), at(0, 14, 40)), { type: "wait", until: "inbox" }]);
    const people = held(s).filter((v) => v.subtype === "person").map((v) => `${v.data["height"]} ${v.data["build"]}`);
    expect(people.sort()).toEqual(["short slight", "tall heavy"]);
  });

  it("police records: three people have an offense; the field contact names Cody and Travis to each other", () => {
    const records = (who: string) => {
      const s = run(rt, [act("police_check", { target: ns(who) })], {}, knowing(ns(who)));
      return { s, found: Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.category === "police_records" && v.subtype !== "missing_person") };
    };
    const withOffense = [...baked.characters.keys()].filter((c) => c.startsWith("case-001:") && baked.events.some((e) => e.type === "criminal_offense" && e.actors[0] === c));
    expect(withOffense.filter((c) => !c.includes("char.gen.")).sort()).toEqual([ns("char.jonah"), ns("char.lyle"), ns("char.travis")]);
    expect(records("char.travis").found.map((v) => v.subtype).sort()).toEqual(["field_contact", "offense"]);
    const cody = records("char.cody");
    expect(cody.found.map((v) => v.subtype)).toEqual(["field_contact"]);
    expect(cody.s.player.knownEntities).toContain(ns("char.travis"));
    expect(records("char.gary").found).toEqual([]);
  });

  it("a visit to the store reveals its pharmacy and dock, and the cameras over them", () => {
    const s = run(rt, [V("campaign:loc.hollis_drug")]);
    for (const id of ["campaign:loc.hollis_drug_pharmacy", "campaign:loc.hollis_drug_dock", "campaign:src.hollis_front_cam", "campaign:src.hollis_pharmacy_cam", "campaign:src.hollis_dock_cam"]) {
      expect(s.player.knownEntities).toContain(id);
    }
  });

  it("pharmacy CCTV: Daniel alone on Day -9, with Kendra on Days -8 and -6 (Kendra's mistake)", () => {
    const s = run(rt, [V("campaign:loc.hollis_drug"), footage("campaign:src.hollis_pharmacy_cam", at(-9, 22), at(-6, 23)), { type: "wait", until: "inbox" }]);
    const people = held(s).filter((v) => v.subtype === "person");
    // Who is there after close, by description (faces are unclear at this quality): Daniel is
    // tall and slight; Kendra is average and medium.
    const evening = (d: number) => [...new Set(people.filter((v) => v.eventTime! >= at(d, 20) && v.eventTime! < at(d + 1, 0)).map((v) => `${v.data["height"]} ${v.data["build"]}`))].sort();
    expect(evening(-9)).toEqual(["tall slight"]);
    expect(evening(-8)).toEqual(["average medium", "tall slight"]);
    expect(evening(-6)).toEqual(["average medium", "tall slight"]);
    expect(people.every((v) => v.data["name"] === null)).toBe(true);
  });

  it("front CCTV sees Daniel close up on Day -1 at 22:14", () => {
    const s = run(rt, [V("campaign:loc.hollis_drug"), footage("campaign:src.hollis_front_cam", at(-1, 22, 10), at(-1, 22, 20)), { type: "wait", until: "inbox" }]);
    expect(held(s).find((v) => v.subtype === "person")).toMatchObject({ eventTime: at(-1, 22, 14), data: { height: "tall", build: "slight" } });
  });

  it("the doorbell camera sees Ruth's car leave home on Day -1 at 22:35", () => {
    const s = run(rt, [V(ns("loc.ruth_home")), footage(ns("src.orchard_rd_doorbell"), at(-1, 22, 30), at(-1, 22, 40)), { type: "wait", until: "inbox" }], {}, knowing(ns("loc.ruth_home")));
    expect(held(s).find((v) => v.subtype === "vehicle")).toMatchObject({ eventTime: at(-1, 22, 35), data: { color: "blue", bodyType: "suv", plateRead: "partial" } });
  });

  it("registration: Travis's tow truck is found by him as a listed driver, registered to Pruitt Towing", () => {
    const s = run(rt, [act("vehicles_by_owner", { target: ns("char.travis") })], {}, knowing(ns("char.travis")));
    const regs = Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.subtype === "registration");
    expect(regs).toHaveLength(1);
    expect(regs[0]!.data).toMatchObject({ plate: "LVS-2958", bodyType: "tow_truck", ownerKind: "organization", listedDrivers: [ns("char.travis")] });
    expect(regs[0]!.source).toBe("campaign:src.vehicle_registry");
  });
});

describe("case 001: evidence browser paths (milestone 5)", () => {
  const rt = makeRuntime(loadAndBake(CASE_DIR));
  const knowing = (...ids: string[]): GameState => {
    const s0 = run(rt, []);
    return { ...s0, player: { ...s0.player, knownEntities: [...s0.player.knownEntities, ...ids] as never } };
  };
  const pull = (reader: string, from: number, to: number): Command[] => [
    { type: "act", action: "campaign:act.pull_plate_reads", target: reader, window: { from, to }, citations: [] } as never,
    { type: "wait", until: "inbox" },
  ];
  const at = (day: number, h: number, m = 0) => -1920 + day * 1440 + h * 60 + m;
  const session = (s: GameState) => new Session(rt, s);

  it("pivot: Ruth's car, once known, picks out her two CR-14 reads from eighteen hours of traffic", () => {
    const CR14 = "campaign:src.cr14_reader";
    const RUTH_CAR = ns("veh.ruth_car");
    const s = session(run(rt, pull(CR14, at(-1, 18), at(0, 12)), {}, knowing(CR14, RUTH_CAR)));
    const all = s.query();
    const hers = s.involving(RUTH_CAR);
    expect(all.rows.length).toBeGreaterThan(10);
    const held = s.player().evidence;
    expect(hers.rows.map((r) => held[r.id as keyof typeof held]!.item.eventTime)).toEqual([at(0, 0, 58), at(0, 2, 32)]);
    expect(hers.rows.every((r) => r.matches.length === 1 && r.matches[0]!.via === "plate" && !r.matches[0]!.partial)).toBe(true);
  });

  it("group by plate: the depot-approach reader logged Cody's plate in at 22:48 and out at 00:41", () => {
    const AREA = "campaign:src.depot_area_reader";
    const s = session(run(rt, pull(AREA, at(-1, 18), at(0, 12)), {}, knowing(AREA)));
    const groups = s.groupBy({}, "plate");
    expect(groups.length).toBeGreaterThan(10);
    expect(groups.find((g) => g.value === "JPF-7240")).toMatchObject({ count: 2, first: at(-1, 22, 48), last: at(0, 0, 41) });
  });
});
