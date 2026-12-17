import { describe, expect, it } from "vitest";
import { bakeCase } from "../engine/bake/bake";
import { checkCase, loadAndBake, loadCaseDir } from "../compiler/check-case";
import { findCopresence } from "../compiler/validate/copresence";
import { baselineRun, validateRun, withRunEvents } from "../compiler/validate/run";
import { Spending } from "../engine/generators/spending";
import { heightBand } from "../engine/model/person";
import { PhoneLife, StoryLog } from "../engine/generators/phone-life";
import { makeRuntime, step } from "../engine/runtime/game";
import type { Command } from "../engine/runtime/commands";
import type { GameState } from "../engine/runtime/game";
import { Sim } from "../engine/runtime/sim";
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
    // Interview text is written person by person: the rest are named until they have theirs.
    expect(report.warnings).toEqual([]);
    expect(baked.setting?.id).toBe("bellwether");
  }, 180_000);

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

  it("quiet: nothing alarms Wade, so the default clock runs", () => {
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
  const footage = (src: string, from: number, to: number): Command => act("request_footage", { target: src, window: { from, to } });
  /** The store's own cameras: ask the store, wait for its answer, then for the footage. */
  const storeFootage = (src: string, from: number, to: number): Command[] => [
    act("request_footage", { target: src, window: { from, to }, authorization: "consent", consentFrom: "campaign:org.hollis_drug" }),
    { type: "wait", until: "inbox" },
    { type: "wait", until: "inbox" },
  ];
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
    const s = run(rt, [V("campaign:loc.hollis_drug"), ...storeFootage("campaign:src.hollis_pharmacy_cam", at(-9, 22), at(-6, 23))]);
    const people = held(s).filter((v) => v.subtype === "person");
    // Who is there after the pharmacy closes and its staff leave, by description (faces are unclear at this quality): Daniel is
    // tall and slight; Kendra is average and medium.
    const evening = (d: number) => [...new Set(people.filter((v) => v.eventTime! >= at(d, 21, 30) && v.eventTime! < at(d + 1, 0)).map((v) => `${v.data["height"]} ${v.data["build"]}`))].sort();
    expect(evening(-9)).toEqual(["tall slight"]);
    expect(evening(-8)).toEqual(["average medium", "tall slight"]);
    expect(evening(-6)).toEqual(["average medium", "tall slight"]);
    expect(people.every((v) => v.data["name"] === null)).toBe(true);
  });

  it("front CCTV sees Daniel close up on Day -1 at 22:14", () => {
    const s = run(rt, [V("campaign:loc.hollis_drug"), ...storeFootage("campaign:src.hollis_front_cam", at(-1, 22, 10), at(-1, 22, 20))]);
    expect(held(s).find((v) => v.subtype === "person")).toMatchObject({ eventTime: at(-1, 22, 14), data: { height: "tall", build: "slight" } });
  });

  it("the doorbell camera sees Ruth's car leave home on Day -1 at 22:35", () => {
    const s = run(rt, [act("canvass", { target: ns("loc.ruth_home") }), footage(ns("src.orchard_rd_doorbell"), at(-1, 22, 30), at(-1, 22, 40)), { type: "wait", until: "inbox" }], {}, knowing(ns("loc.ruth_home")));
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

describe("case 001: interviews (milestone 7)", () => {
  const rt = makeRuntime(loadAndBake(CASE_DIR));
  const DANIEL = ns("char.daniel");
  const CODY = ns("char.cody");
  const AREA = "campaign:src.depot_area_reader";
  const at = (day: number, h: number, m = 0) => -1920 + day * 1440 + h * 60 + m;
  const knowing = (...ids: string[]): GameState => {
    const s0 = run(rt, []);
    return { ...s0, player: { ...s0.player, knownEntities: [...s0.player.knownEntities, ...ids] as never } };
  };
  const meet = (who: string): Command => ({ type: "act", action: "campaign:act.interview", target: who, citations: [] }) as never;
  const ask = (topic: string, extra: Record<string, unknown> = {}): Command => ({ type: "interview_ask", topic: `campaign:topic.${topic}`, press: false, ...extra }) as never;
  const show = (evidence: string): Command => ({ type: "interview_present", evidence }) as never;
  /** Every reader's hits on a plate, from Day -3 to T0. */
  const search = (plate: string): Command[] => [
    { type: "act", action: "campaign:act.search_plate_reads", query: { plate }, window: { from: at(-3, 0), to: 0 }, citations: [] } as never,
    { type: "wait", until: "inbox" },
  ];
  const said = (s: GameState) => s.player.interviews.at(-1)!.exchanges.at(-1)!.answer.join(" ");
  const tellsOf = (s: GameState) => Object.values(s.world.evidenceProvenance).flatMap((h) => h.supports ?? []).map((f) => f.replace("case-001:fact.", "")).sort();

  it("Erin volunteers the dinner and the breakup, and the envelope only when asked what he left", () => {
    const s = run(rt, [meet(ns("char.erin"))]);
    expect(said(s)).toMatch(/dinner here on Sunday.*broke up\. He told me on Wednesday/);
    expect(said(s)).not.toMatch(/envelope/);
    expect(s.player.knownEntities).toContain(ns("char.maya"));
    const about = run(rt, [meet(ns("char.erin")), ask("about", { subject: DANIEL })]);
    expect(said(about)).not.toMatch(/envelope/);
    for (const q of ["left_anything", "state_of_mind"]) {
      const t = run(rt, [meet(ns("char.erin")), ask(q, { subject: DANIEL })]);
      expect(said(t)).toMatch(/envelope on Wednesday/);
      expect(t.player.knownEntities).toContain(ns("obj.envelope"));
    }
  });

  it("Jonah is honest but off on the time, and gives the dirty boss only when asked about the store", () => {
    const s = run(rt, [meet(ns("char.jonah"))], {}, knowing(ns("char.jonah")));
    expect(said(s)).toMatch(/The Lantern on Tuesday\. It was around 22:00/);
    expect(said(s)).toMatch(/come into some money/);
    expect(said(s)).not.toMatch(/dirty/);
    const lantern = Object.values(s.player.evidence).find((e) => String(e.item.data["statement"]).includes("Lantern"))!;
    expect(lantern.item.eventTime).toBe(at(-5, 22));
    expect(said(run(rt, [ask("about", { subject: "campaign:org.hollis_drug" })], {}, s))).toMatch(/dirty/);
  });

  it("Cody: from T0, a plate read near the depot names him, breaks his lie, and leads to the cabin", () => {
    const reads = run(
      rt,
      [
        // From T0: Daniel's plate leads to the depot lot, the lot to the depot, and the depot to the
        // reader on the road in.
        ...search("HKM-3082"),
        V("campaign:loc.bus_depot_lot"),
        V("campaign:loc.bus_depot"),
        { type: "act", action: "campaign:act.pull_plate_reads", target: AREA, window: { from: at(-1, 22), to: at(0, 2) }, citations: [] } as never,
        { type: "wait", until: "inbox" },
        { type: "act", action: "campaign:act.registration_lookup", query: { plate: "JPF-7240" }, citations: [] } as never,
      ],
    );
    expect(reads.player.knownEntities).toContain(CODY);
    const read = Object.values(reads.player.evidence).find((e) => e.item.subtype === "read" && e.item.data["plate"] === "JPF-7240")!.item.id;

    const lie = run(rt, [meet(CODY), ask("whereabouts", { window: { from: at(-1, 22), to: at(0, 2) } })], {}, reads);
    expect(said(lie)).toBe("Saturday? I was home all night.");
    // The lie counts for nothing, and asking on gets nowhere: he hasn't been shown the read.
    expect(tellsOf(lie)).toEqual([]);
    expect(said(run(rt, [ask("about", { subject: DANIEL })], {}, lie))).not.toMatch(/dock|cabin/);

    const broken = run(rt, [show(read), ask("about", { subject: DANIEL })], {}, lie);
    expect(broken.player.interviews.at(-1)!.exchanges.at(-2)!.answer.join(" ")).toMatch(/I wasn't home\. I drove Daniel's car/);
    expect(said(broken)).toMatch(/loading dock.*cabin/);
    expect(tellsOf(broken)).toEqual(["abduction", "car_staged", "location", "wade_threat"]);

    // What he said about the cabin is a record to cite for the emergency.
    const word = Object.values(broken.player.evidence).find((e) => e.item.locations.includes(ns("loc.kessler_cabin") as never))!.item.id;
    const found = run(rt, [{ type: "act", action: "campaign:act.enter_place", target: ns("loc.kessler_cabin"), authorization: "exigent", citations: [word] } as never], {}, broken);
    expect(found.player.found.map((f) => f.who)).toEqual([DANIEL]);
    expect(found.player.ended).toBeUndefined(); // the case goes on until the report is filed
    expect(validateRun(rt.baked, found)).toEqual([]);
  });

  describe("what breaks Cody and Ruth", () => {
    const RUTH = ns("char.ruth");
    const { lines } = rt.baked.worldRules.interviews!;
    /** Holding these records, sits down with someone and shows those `pick` chooses, one by one. */
    const confront = (who: string, commands: Command[], pick: (v: { subtype: string; eventTime?: number | null | undefined; data: Record<string, unknown> }) => boolean, ...known: string[]) => {
      const held = run(rt, commands, {}, knowing(CODY, RUTH, ...known));
      const ids = Object.values(held.player.evidence).filter((e) => pick(e.item as never)).map((e) => e.item.id);
      expect(ids.length).toBeGreaterThan(0);
      return run(rt, [meet(who), ...ids.map(show)], {}, held);
    };
    const opened = (s: GameState) =>
      s.player.interviews.at(-1)!.exchanges.filter((x) => x.kind === "show").map((x) => !x.answer.every((l) => [...lines.unmoved.calm, ...(lines.unmoved.nervous ?? [])].includes(l)));
    const depotCam = [
      V("campaign:loc.bus_depot_lot"),
      { type: "act", action: "campaign:act.request_footage", target: "campaign:src.depot_cam", window: { from: at(0, 0, 15), to: at(0, 0, 30) }, citations: [] } as never,
      { type: "wait", until: "inbox" } as never,
    ];
    const LOT = "campaign:loc.bus_depot_lot";
    const none = (s: GameState) => expect(opened(s).some(Boolean)).toBe(false);
    const all = (s: GameState) => expect(opened(s).every(Boolean)).toBe(true);
    const read = (v: { subtype: string }) => v.subtype === "read";

    it("Daniel's car in the depot lot, read or on camera, breaks neither", () => {
      for (const who of [CODY, RUTH]) {
        none(confront(who, search("HKM-3082"), read));
        none(confront(who, depotCam, (v) => v.subtype === "vehicle", LOT));
      }
    });

    it("Ruth's own car on Route 9 and CR-14 doesn't break her", () => {
      const s = confront(RUTH, search("DWT-5619"), read);
      expect(opened(s).length).toBeGreaterThan(2);
      none(s);
    });

    it("Cody's pickup at the depot and the hooded driver break both", () => {
      for (const who of [CODY, RUTH]) {
        all(confront(who, depotCam, (v) => v.subtype === "person", LOT));
        expect(opened(confront(who, search("JPF-7240"), read))).toContain(true);
      }
    });

    it("Travis's truck on the day of the apartment search breaks Ruth, and means nothing to Cody", () => {
      const that = (v: { subtype: string; eventTime?: number | null | undefined }) => read(v) && v.eventTime! >= at(0, 13) && v.eventTime! < at(0, 15);
      const s = confront(RUTH, search("LVS-2958"), that);
      // The first read opens her; nothing is left for the next one to open.
      expect(opened(s)[0]).toBe(true);
      none(confront(CODY, search("LVS-2958"), that));
    });

    it("the ransacked apartment by itself doesn't break Ruth: it doesn't show whose work it was", () => {
      const enter = { type: "act", action: "campaign:act.enter_place", target: ns("loc.daniel_apartment"), authorization: "exigent", citations: [ns("ev.start_1")] } as never;
      none(confront(RUTH, [enter], (v) => v.subtype === "scene"));
    });

    it("Cody's confession breaks Ruth", () => {
      const s = confront(CODY, search("JPF-7240"), read);
      const told = Object.values(s.player.evidence).find((e) => /I wasn't home/.test(String(e.item.data["statement"])))!.item.id;
      all(run(rt, [meet(RUTH), show(told)], {}, s));
    });
  });

  it("the interview script plays from T0: Erin's envelope, then Maya, who is a day off", () => {
    const s = run(rt, readScript("case-001-interviews"));
    expect(validateRun(rt.baked, s)).toEqual([]);
    expect(s.player.interviews.map((i) => i.character)).toEqual([ns("char.erin"), ns("char.maya")]);
    // The last one is the traveler's tip, which came in meanwhile.
    expect(tellsOf(s)).toEqual(["daniel_maya_breakup", "daniel_maya_breakup", "daniel_missed_dinner", "daniel_wants_to_leave", "envelope_given", "maya_last_call", "passenger_boarded_0540"]);
    const call = Object.values(s.player.evidence).find((e) => e.item.source === ns("char.maya") && /last time we talked/.test(String(e.item.data["statement"])))!;
    expect(call.item.data["statement"]).toMatch(/on Thursday/); // it was Wednesday
  });

  it("Kendra has to be pressed about Daniel staying late and about her posts", () => {
    const KENDRA = ns("char.kendra");
    const s = run(rt, [meet(KENDRA), ask("about", { subject: DANIEL })], {}, knowing(KENDRA));
    expect(said(s)).not.toMatch(/stayed late/);
    const pressed = run(rt, [ask("about", { subject: DANIEL, press: true }), ask("about", { subject: KENDRA, press: true })], {}, s);
    expect(tellsOf(pressed)).toEqual(["daniel_promoted", "daniel_stayed_late", "kendra_angry_posts"]);
  });

  it("Wade tells his two lies, dodges about Daniel, and gives nothing away", () => {
    const [WADE, RUTH, TRAVIS] = [ns("char.wade"), ns("char.ruth"), ns("char.travis")];
    const from = knowing(WADE, RUTH, TRAVIS);
    const answer = (subject: string) => said(run(rt, [meet(WADE), ask("about", { subject })], {}, from));
    expect(answer(RUTH)).toBe("Ruth Kessler? Towed her car once. That's all I know about her.");
    expect(answer(TRAVIS)).toMatch(/at the lot on Sunday/);
    const { evasive } = rt.baked.interviewText.get(WADE as never)!;
    expect(evasive).toContain(answer(DANIEL));
  });

  it("Ron Tillis repeats the Columbus story when shown the tip, and dodges about Wade", () => {
    const [RON, WADE] = [ns("char.driver_b"), ns("char.wade")];
    const held = run(rt, readScript("case-001-false-tip"));
    const tip = Object.values(held.player.evidence).find((e) => /Columbus bus station/.test(JSON.stringify(e.item.data)))!.item.id;
    const known = { ...held, player: { ...held.player, knownEntities: [...new Set([...held.player.knownEntities, RON, WADE])].sort() as never } };
    const s = run(rt, [meet(RON), ask("about", { subject: WADE }), show(tip), ask("about", { subject: WADE })], {}, known);
    const answers = s.player.interviews.at(-1)!.exchanges.map((x) => x.answer.join(" "));
    const { evasive } = rt.baked.interviewText.get(RON as never)!;
    expect(answers[2]).toMatch(/the bus station in Columbus, Monday morning/);
    // What he says about it counts for nothing.
    expect(tellsOf(s)).toEqual(tellsOf(held));
    for (const a of [answers[1]!, answers[3]!]) expect(evasive!.map((e) => e.replace(/\{[^|}]*\|([^}]*)\}/g, "$1"))).toContain(a);
  });

  it("Travis won't talk, and Daniel can't be reached", () => {
    const s = run(rt, [meet(ns("char.travis")), meet(DANIEL)], {}, knowing(ns("char.travis")));
    expect(s.player.log.map((l) => l.result)).toEqual(["refused", "unreachable"]);
    expect(s.player.interviews).toEqual([]);
  });

  it("Ruth can't be reached during her supply run", () => {
    const RUTH = ns("char.ruth");
    const s = run(rt, [{ type: "wait", minutes: at(1, 17) } as never, meet(RUTH)], {}, knowing(RUTH));
    expect(s.player.log.at(-1)!.result).toBe("unreachable");
  });
});

describe("case 001: the pharmacy (milestone 8a)", () => {
  const rt = makeRuntime(loadAndBake(CASE_DIR));
  const rows = (s: GameState, subtype: string) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.subtype === subtype);
  const byTheBook = run(rt, readScript("case-001-pharmacy"));
  const shortcut = run(rt, readScript("case-001-gary-offer"));

  it("the alarm log shows Ruth's code at 23:21 and 23:58, after Daniel closed", () => {
    const alarm = rows(byTheBook, "entry").filter((v) => v.data["system"] === "alarm" && v.eventTime! >= -2100);
    expect(alarm.map((v) => [v.eventTime, v.data["action"], v.data["user"]])).toEqual([
      [-2026, "arm", "Daniel Mercer"],
      [-1959, "disarm", "Ruth Kessler"],
      [-1922, "arm", "Ruth Kessler"],
    ]);
  });

  it("the subpoena brings 14 months of fills, where every one of Voss's is cash at the drive-thru", () => {
    const fills = rows(byTheBook, "dispensing");
    expect(fills.length).toBeGreaterThan(4000);
    const voss = fills.filter((v) => v.data["prescriber"] === "Dr. Alan Voss");
    expect(voss.length).toBeGreaterThan(100);
    expect(voss.every((v) => v.data["payment"] === "cash" && v.data["pickup"] === "drive_thru")).toBe(true);
    const same = fills.filter((v) => v.data["payment"] === "cash" && v.data["pickup"] === "drive_thru");
    expect(voss.length).toBeGreaterThan(same.length / 3);
    expect(byTheBook.player.knownEntities).toContain(ns("char.voss"));
    expect(byTheBook.player.interviews.at(-1)!.exchanges[0]!.answer.join(" ")).toMatch(/didn't write them/);
  });

  it("the schedule shows Kendra closing with Daniel only twice, so her \"three or four times\" is a mistake", () => {
    const late = (who: string) =>
      rt.baked.events
        .filter((e) => e.type === "shift" && e.payload["employee"] === ns(who) && e.payload["role"] !== "sales associate" && e.t >= -1920 - 19 * 1440 && e.t < 0)
        .filter((e) => e.tEnd! - e.t === 480 && (e.t + 1920 + 1440 * 100) % 1440 === 14 * 60)
        .map((e) => Math.floor((e.t + 1920) / 1440));
    const kendra = new Set(late("char.kendra"));
    expect(late("char.daniel").filter((d) => kendra.has(d))).toEqual([-8, -6]);
  });

  it("Gary admits the fudging when shown his own shrink adjustment", () => {
    const src = "campaign:src.hollis_store_records" as never;
    const held = run(rt, [
      { type: "act", action: "campaign:act.interview", target: ns("char.erin"), citations: [] } as never,
      { type: "interview_end" },
      V("campaign:loc.hollis_drug"),
      { type: "act", action: "campaign:act.request_business_records", target: src, window: { from: -60000, to: 0 }, authorization: "consent", consentFrom: "campaign:org.hollis_corporate", citations: [] } as never,
      { type: "wait", until: "inbox" },
      { type: "wait", until: "inbox" },
    ]);
    const shrink = rows(held, "shrink_adjustment")[0]!;
    expect(shrink.data["departments"]).toEqual(["cosmetics", "general merchandise"]);
    const shown = run(rt, [{ type: "act", action: "campaign:act.interview", target: ns("char.gary"), citations: [] } as never, { type: "interview_present", evidence: shrink.id } as never], {}, held);
    expect(shown.player.interviews.at(-1)!.exchanges.at(-1)!.answer.join(" ")).toMatch(/never touched the drug counts/);
  });

  it("Gary's offer brings the same rows, says he consented, and can't support a finding", () => {
    const [a, b] = [byTheBook, shortcut].map((s) => rows(s, "dispensing"));
    expect(b!.map((v) => v.data)).toEqual(a!.map((v) => v.data));
    expect(b![0]).toMatchObject({ legalBasis: "consent", consentBy: ns("char.gary") });
    const proper = { hasEvidenceMatching: { establishesFact: ns("fact.scheme"), legalBasisIn: ["none", "consent", "subpoena", "warrant", "exigent"] } } as never;
    const holds = (s: GameState, c: never) => new Sim(rt.baked, s, rt.resolvers).holds(c);
    expect(holds(byTheBook, proper)).toBe(true);
    expect(holds(shortcut, proper)).toBe(false);
    expect(holds(shortcut, { hasEvidenceMatching: { establishesFact: ns("fact.scheme") } } as never)).toBe(true);
    expect(JSON.stringify(shortcut.player)).not.toMatch(/improper|no_authority/);
  });

  it("both logs are valid", () => {
    for (const s of [byTheBook, shortcut]) expect(validateRun(rt.baked, s).filter((f) => f.severity === "error")).toEqual([]);
  });
});

describe("case 001: phones (milestone 8b)", () => {
  const rt = makeRuntime(loadAndBake(CASE_DIR));
  const at = (day: number, h: number, m = 0) => -1920 + day * 1440 + h * 60 + m;
  const rows = (s: GameState, subtype: string) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.subtype === subtype);
  const number = (phone: string) => rt.baked.entities.get(ns(`phone.${phone}`) as never)!.attrs["number"];
  const pinged = run(rt, readScript("case-001-ping"));
  const calls = run(rt, readScript("case-001-phones"));
  const dump = run(rt, readScript("case-001-dump"));
  const CABIN = ns("loc.kessler_cabin");
  /** The whole idle run's log, with every supply run in it. */
  const log = withRunEvents(rt.baked, baselineRun(rt.baked)).events;
  const story = new StoryLog(rt.baked, log);
  const life = PhoneLife.of(rt.baked);

  it("the emergency ping on Daniel's phone: off, last in the depot's area at 00:20, and proper", () => {
    const [ping] = rows(pinged, "ping");
    expect(ping).toMatchObject({ eventTime: at(0, 0, 20), legalBasis: "exigent", data: { area: "campaign:src.tower_depot", state: "off" } });
    expect(pinged.world.evidenceProvenance[ping!.id]!.improper).toBeUndefined();
    expect(pinged.player.knownEntities).toContain("campaign:loc.bus_depot_lot");
  });

  it("Daniel's phone: nothing after 00:20 but calls nobody answers, though the car is towed with it", () => {
    const phone = ns("phone.daniel");
    expect(life.stays(phone, at(0, 0, 21), at(4, 8), story)).toEqual([]);
    const after = [...life.talk(phone, at(0, 0, 21), at(4, 8), story), ...log.filter((e) => e.type === "call" && e.t > at(0, 0, 20) && e.actors.includes(phone as never))];
    expect(after.length).toBeGreaterThan(0);
    expect(after.filter((e) => e.actors.filter((a) => a.includes(":phone."))[0] === phone)).toEqual([]);
    expect(after.filter((e) => e.type === "call" && e.payload["answered"] !== false)).toEqual([]);
  });

  it("Ruth's phone lies at home through the abduction and every supply run", () => {
    const home = life.towerOf.get(ns("loc.ruth_home"));
    const trips = log.filter((e) => e.actors.includes(ns("char.ruth") as never) && e.location === CABIN);
    expect(new Set(trips.map((e) => Math.floor((e.t + 1920) / 1440))).size).toBeGreaterThanOrEqual(3);
    for (const e of [...trips, { t: at(-1, 23, 30) }]) {
      const [stay, ...rest] = life.stays(ns("phone.ruth"), e.t, e.t, story);
      expect([stay?.area, rest.length]).toEqual([home, 0]);
    }
  });

  it("Ruth's calls: Pruitt Towing after the confrontation and on Day 0, and Cody", () => {
    const between = (a: string, b: string) => rows(calls, "call").filter((v) => v.data["from"] === number(a) && v.data["to"] === number(b)).map((v) => [v.eventTime, v.data["minutes"]]);
    expect(between("ruth", "pruitt_business")).toEqual([[at(-3, 22, 40), 11], [at(0, 9, 30), 6]]);
    expect(between("ruth", "cody")).toEqual(expect.arrayContaining([[at(-2, 21), 34], [at(0, 7, 30), 8]]));
    expect(rows(calls, "subscriber").map((v) => [v.data["number"], v.data["subscriber"], v.data["user"]])).toContainEqual([number("pruitt_business"), "campaign:org.pruitt_towing", ns("char.wade")]);
  });

  it("Cody's past locations near the depot break \"home all night\" and lead to the cabin", () => {
    const depot = rows(calls, "stay").filter((v) => v.data["area"] === "campaign:src.tower_depot").map((v) => [v.eventTime, v.data["until"]]);
    expect(depot).toEqual([[at(-1, 22, 48), at(-1, 23, 1)], [at(0, 0, 19), at(0, 0, 41)]]);
    const said = calls.player.interviews.at(-1)!.exchanges.map((x) => x.answer.join(" "));
    expect(said[1]).toBe("Saturday? I was home all night.");
    expect(said[2]).toMatch(/I wasn't home/);
    expect(said[3]).toMatch(/cabin/);
  });

  it("the depot's tower dump holds Cody's and Daniel's phones among many", () => {
    const phones = new Set(rows(dump, "tower").map((v) => v.data["phone"]));
    expect(phones).toContain(number("cody"));
    expect(phones).toContain(number("daniel"));
    expect(phones).not.toContain(number("ruth"));
    expect(phones.size).toBeGreaterThan(15);
  });

  it("no phone's locations ever mention the cabin, not even one that is up there", () => {
    const s0 = run(rt, []);
    const lyle = ns("phone.lyle");
    const there = log.find((e) => e.location === CABIN && e.actors.includes(lyle as never) && e.tEnd! > e.t)!;
    const s: GameState = { ...s0, player: { ...s0.player, knownEntities: [...s0.player.knownEntities, lyle] as never } };
    const ping = { type: "act", action: "campaign:act.ping_phone", target: lyle, authorization: "exigent", citations: [] } as never;
    // Filing and answering take half an hour between them.
    const all = run(rt, [{ type: "wait", minutes: there.t - 28 }, ping, { type: "wait", until: "inbox" }], {}, s);
    expect(rows(all, "ping").map((v) => v.data["area"])).toEqual([life.towerOf.get(CABIN)]);
    expect(JSON.stringify(all.player)).not.toContain("kessler_cabin");
  });

  it("Cody's texts with Ruth come back deleted after his interview; hers still have the words", () => {
    const s = run(rt, [{ type: "wait", minutes: 60 }], {}, calls);
    const ask = (p: string) => ({ type: "act", action: "campaign:act.request_texts", target: ns(`phone.${p}`), window: { from: at(-3, 0), to: s.player.clock - 30 }, authorization: "warrant", citations: rows(s, "call").filter((v) => v.data["from"] === number("ruth") && v.data["to"] === number("cody")).slice(0, 2).map((v) => v.id) }) as never;
    const inbox: Command = { type: "wait", until: "inbox" };
    const read = (p: string) => {
      const got = run(rt, [ask(p), inbox, inbox], {}, s);
      expect(validateRun(rt.baked, got).filter((f) => f.severity === "error")).toEqual([]);
      return rows(got, "message").filter((v) => [v.data["from"], v.data["to"]].includes(number(p === "cody" ? "ruth" : "cody") as never));
    };
    const [his, hers] = [read("cody"), read("ruth")];
    expect(his.length).toBeGreaterThan(0);
    expect(his.map((v) => v.eventTime)).toEqual(hers.map((v) => v.eventTime));
    expect(his.every((v) => v.data["wording"] === null && v.data["state"] === "deleted")).toBe(true);
    expect(hers.every((v) => typeof v.data["wording"] === "string")).toBe(true);
  });

  it("the logs are valid, and everyone a record names can be found by name", () => {
    for (const s of [pinged, calls, dump]) expect(validateRun(rt.baked, s)).toEqual([]);
    const people = new Set([...rt.baked.entities.values()].filter((e) => e.kind === "character").map((e) => e.id as string));
    const named = rt.baked.events.flatMap((e) => ["patient", "prescriber", "employee"].map((k) => e.payload[k]).filter((x) => typeof x === "string"));
    expect(named.length).toBeGreaterThan(5000);
    expect([...new Set(named)].filter((x) => !people.has(x as string))).toEqual([]);
  });
});

describe("case 001: money, buses and institutions (milestone 8c)", () => {
  const rt = makeRuntime(loadAndBake(CASE_DIR));
  const b = rt.baked;
  const at = (day: number, h: number, m = 0) => -1920 + day * 1440 + h * 60 + m;
  const rows = (s: GameState, subtype: string) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.subtype === subtype);
  const suspicion = (s: GameState) => (s.world.counters as Record<string, number>)[ns("ctr.suspicion")];
  const PRUITT = "campaign:org.pruitt_towing";
  const INBOX: Command = { type: "wait", until: "inbox" };
  const seeded = (seed: string) => {
    const r = loadCaseDir(CASE_DIR);
    const baked = r.ok ? bakeCase(r.case, { seed }) : undefined;
    if (!baked?.ok) throw new Error(`can't bake ${seed}`);
    return baked.baked;
  };
  const daniel = run(rt, readScript("case-001-daniel"));
  const ruth = run(rt, readScript("case-001-propane"));
  const records = (target: string, window: { from: number; to: number }, citations: readonly string[]) =>
    ({ type: "act", action: "campaign:act.request_financial_records", target, window, authorization: "subpoena", citations }) as never as Command;

  it("Daniel: no ticket and no institution has him, and his page says so", () => {
    const page = new Session(rt, daniel).personPage(ns("char.daniel"))!;
    for (const f of ["tickets", "institutions"]) expect(page.sections.flatMap((x) => x.fields).find((x) => x.id === f), f).toMatchObject({ values: [], nothingOnFileAt: expect.any(Number) });
    expect(rows(daniel, "stay")).toEqual([]);
    expect(rows(daniel, "ticket").map((v) => v.data["passenger"])).not.toContain("Daniel Mercer");
  });

  it("Daniel: $3,100 in savings untouched, nothing on any card after Day -1, on any seed", () => {
    const savings = rows(daniel, "account").find((v) => v.data["type"] === "savings")!;
    expect(savings.data).toMatchObject({ balance: 3100, lastUsed: null });
    for (const v of rows(daniel, "account")) expect((v.data["lastUsed"] as number | null) ?? -Infinity).toBeLessThan(at(0, 0));
    for (const seed of ["case-001", "s1", "s2"]) {
      const c = seeded(seed);
      const log = withRunEvents(c, baselineRun(c)).events;
      const after = Spending.of(c).of(ns("char.daniel"), at(-1, 22, 14), at(4, 8), new StoryLog(c, log));
      expect(after.filter((e) => e.payload["automatic"] !== true), seed).toEqual([]);
    }
  });

  it("the bar charge is at 21:15 on Day -5, so Jonah's \"around 10\" is off", () => {
    expect(rows(daniel, "transaction").filter((v) => v.data["party"] === "campaign:org.the_lantern").map((v) => v.eventTime)).toContain(at(-5, 21, 15));
  });

  it("no bus leaves on Day 0 before 05:40, and the ticket for it is Owen Strand's", () => {
    expect(Math.min(...rows(daniel, "departure").map((v) => v.eventTime!))).toBe(at(0, 5, 40));
    expect(rows(daniel, "ticket").filter((v) => v.data["departs"] === at(0, 5, 40)).map((v) => v.data["passenger"])).toEqual(["Owen Strand"]);
  });

  it("Ruth: the feed store, then the propane company, whose order book leads to the cabin", () => {
    const paid = (org: string) => rows(ruth, "transaction").filter((v) => v.data["party"] === `campaign:org.${org}`).map((v) => [v.eventTime, v.data["kind"]]);
    expect(paid("harlan_feed")).toEqual([[at(1, 17, 31), "card"]]);
    expect(paid("harlan_propane")).toEqual([[at(1, 20, 45), "card_by_phone"]]);
    const orders = rows(ruth, "order");
    expect(orders.length).toBeGreaterThan(3);
    expect(orders.filter((v) => v.data["customer"] === "Ruth Kessler").map((v) => v.data)).toEqual([{ customer: "Ruth Kessler", item: "Emergency propane fill", deliverTo: ns("loc.kessler_cabin"), takenBy: "Lyle Hatcher" }]);
    expect(ruth.player.ended).toMatchObject({ outcome: ns("outcome.rescued_ring_intact") });
    expect(suspicion(ruth)).toBe(0);
  });

  it("Pruitt Towing: cash is paid in the day after every fill, in step with the pills", () => {
    const fills = b.events.filter((e) => e.type === "dispense" && e.payload["prescriber"] === ns("char.voss"));
    const deposits = b.events.filter((e) => e.type === "cash_deposit" && e.actors.includes(ns("acct.pruitt_business") as never));
    expect([fills.length, deposits.length]).toEqual([120, 120]);
    for (const f of fills) expect(deposits.filter((d) => d.t - f.t === 1080).map((d) => d.payload["amount"]), f.id).toEqual([Number(f.payload["quantity"]) * 20]);
  });

  it("Pruitt Towing's records alarm Wade once, and only when the court says yes", () => {
    const s = run(rt, readScript("case-001-phones"));
    const line = b.entities.get(ns("phone.pruitt_business") as never)!.attrs["number"];
    const cited = rows(s, "call").filter((v) => v.data["to"] === line).map((v) => v.id);
    const window = { from: at(-14, 0), to: at(1, 0) };
    const refused = run(rt, [records(PRUITT, window, []), INBOX], {}, s);
    expect(rows(refused, "account")).toEqual([]);
    expect(suspicion(refused)).toBe(suspicion(s));
    const granted = run(rt, [records(PRUITT, window, cited), INBOX, INBOX], {}, s);
    expect(rows(granted, "transaction").filter((v) => v.data["kind"] === "atm_deposit").length).toBeGreaterThanOrEqual(3);
    expect(rows(granted, "transaction").some((v) => v.data["kind"] === "cash_deposit")).toBe(true);
    expect(suspicion(granted)).toBe(suspicion(s)! + 1);
    expect(suspicion(run(rt, [records(PRUITT, window, cited), INBOX, INBOX], {}, granted))).toBe(suspicion(s)! + 1);
  });

  it("the logs are valid, and passengers and customers can be found by name", () => {
    for (const s of [daniel, ruth]) expect(validateRun(b, s)).toEqual([]);
    const named = b.events.flatMap((e) => ["passenger", "customer", "takenBy"].map((k) => e.payload[k]).filter((x) => typeof x === "string"));
    expect(named.length).toBeGreaterThan(500);
    expect([...new Set(named)].filter((x) => !b.entities.has(x as string))).toEqual([]);
  });
});

describe("case 001: public and police records (milestone 8d)", () => {
  const rt = makeRuntime(loadAndBake(CASE_DIR));
  const rows = (s: GameState, subtype: string) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.subtype === subtype);
  const find = (action: string, name: string) => ({ type: "act", action: `campaign:act.${action}`, query: { name }, citations: [] }) as never as Command;
  const CABIN = ns("loc.kessler_cabin");
  const s = run(rt, readScript("case-001-deed"));
  const at = (day: number, h: number, m = 0) => -1920 + day * 1440 + h * 60 + m;

  it("\"Kessler\" has the house and the cabin on file, and neither gets the player in: Ruth's car at the junction does", () => {
    const deeds = rows(s, "deed").map((v) => [v.data["to"], v.locations[0], v.data["county"]]);
    expect(deeds).toHaveLength(3);
    expect(deeds).toEqual(expect.arrayContaining([["Martin Kessler", CABIN, "Harlan"], ["Estate of Martin Kessler", CABIN, "Harlan"], ["Ruth Kessler", ns("loc.ruth_home"), null]]));
    // Like everyone else's, a deed of sale names the seller and the price; the estate paid nothing.
    for (const { data } of rows(s, "deed")) expect([typeof data["from"], typeof data["price"]]).toEqual(["string", data["how"] === "sale" ? "number" : "object"]);
    expect(run(rt, []).player.knownEntities).not.toContain(CABIN);
    expect(s.player.ended).toMatchObject({ outcome: ns("outcome.rescued_ring_intact") });
    const DEED = Object.values(s.player.evidence).find((e) => e.item.subtype === "deed" && e.item.locations[0] === CABIN)!.item.id;
    // At the cabin, on the deed alone, the player stays outside and sees nobody.
    const outside = run(rt, readScript("case-001-deed").slice(0, 4));
    expect(outside.player.visited).toContain(CABIN);
    // The case starts at the police station, 55 minutes from the cabin (bible, Travel), and a look takes 20.
    expect(outside.player.log.at(-1)!.at - outside.player.log.at(-1)!.startedAt).toBe(75);
    expect([outside.player.found, outside.player.ended]).toEqual([[], undefined]);
    const refused = step(rt, outside, { type: "act", action: "campaign:act.enter_place", target: CABIN, authorization: "exigent", citations: [DEED] } as never);
    expect(!refused.ok && refused.errors.join()).toMatch(/A plain lookup doesn't count/);
    expect(!refused.ok && refused.errors.join()).not.toMatch(/Daniel|Ruth/);
  });

  it("of everyone who writes or fills prescriptions, only Voss has an inactive license, and he has a home in Florida", () => {
    expect(rows(s, "professional_license")).toMatchObject([{ data: { holder: "Dr. Alan Voss", profession: "Physician", status: "inactive", reason: "Retired" } }]);
    const last = new Map(rt.baked.events.filter((e) => e.type === "license_status_change").map((e) => [e.actors[0] as string, e.payload["status"]]));
    const prescribers = new Set(rt.baked.events.flatMap((e) => (typeof e.payload["prescriber"] === "string" ? [e.payload["prescriber"]] : [])));
    expect(prescribers.size).toBeGreaterThan(10);
    for (const p of prescribers) expect([p, last.get(p)]).toEqual([p, p === ns("char.voss") ? "inactive" : "active"]);
    const pharmacists = new Set(rt.baked.events.filter((e) => e.type === "shift" && e.payload["role"] === "pharmacist").map((e) => e.payload["employee"] as string));
    expect(pharmacists.size).toBeGreaterThan(1);
    for (const p of pharmacists) expect([p, last.get(p)]).toEqual([p, "active"]);
    expect(rows(run(rt, [find("property_search", "Voss")]), "deed").filter((v) => v.data["state"] === "Florida")).toHaveLength(1);
  });

  it("the towing company is registered to Wade", () => {
    const reg = rows(s, "business_registration").find((v) => v.data["business"] === "campaign:org.pruitt_towing")!;
    expect(reg.data).toMatchObject({ form: "llc", owners: ["Wade Pruitt"], status: "active" });
  });

  it("the police have the ticket on Daniel's car from Day 1, 10:00, and the tow from Day 2", () => {
    const check = { type: "act", action: "campaign:act.police_vehicle_check", target: ns("veh.daniel_car"), citations: [] } as never as Command;
    const by = (t: number) => run(rt, [{ type: "wait", minutes: t - 10 }, check]);
    expect(Object.values(by(at(1, 9, 50)).player.evidence).filter((e) => e.item.category === "police_records" && e.item.subtype !== "missing_person")).toEqual([]);
    const ticketed = by(at(1, 10, 30));
    expect(rows(ticketed, "parking_ticket")).toMatchObject([{ eventTime: at(1, 10), data: { plate: "HKM-3082" }, locations: ["campaign:loc.bus_depot_lot"] }]);
    expect(rows(ticketed, "tow")).toEqual([]);
    const towed = by(at(2, 12));
    expect(rows(towed, "tow")).toHaveLength(1);
    expect(towed.player.knownLocations[ns("veh.daniel_car")]).toBe(rows(towed, "tow")[0]!.data["to"]);
  });

  it("the logs are valid", () => {
    expect(validateRun(rt.baked, s)).toEqual([]);
  });
});

describe("case 001: social media, tips and the canvass (milestone 8e)", () => {
  const rt = makeRuntime(loadAndBake(CASE_DIR));
  const at = (day: number, h: number) => -1920 + day * 1440 + h * 60;
  const tellsOf = (s: GameState) => [...new Set(Object.values(s.world.evidenceProvenance).flatMap((h) => h.supports ?? []))].map((f) => f.replace("case-001:fact.", "")).sort();
  const play = (name: string) => run(rt, readScript(`case-001-${name}`));
  const [posts, falseTip, lyle, canvass] = [play("posts"), play("false-tip"), play("lyle"), play("canvass")];
  const items = (s: GameState, subtype: string, seq?: number) =>
    Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.subtype === subtype && (seq === undefined || v.id.startsWith(ns(`ev.r${seq}_`))));
  const ANGRY = /Unbelievable|hard work pays off/;
  const angry = (s: GameState, seq: number) => items(s, "post", seq).filter((v) => ANGRY.test(String(v.data["text"])));

  it("a canvass of Linden Court finds the neighbor: a company jacket, and a truck she calls red", () => {
    const said = items(canvass, "statement").filter((v) => v.source === ns("char.neighbor")).map((v) => String(v.data["statement"]));
    expect(said).toHaveLength(2);
    expect(said.join(" ")).toMatch(/tow-company jackets.*Red, I think/s);
    expect(tellsOf(canvass)).toEqual(["tow_jacket_man", "tow_truck_on_linden"]);
  });

  it("Kendra deletes two posts after her interview; Brooke's share and the platform still have them", () => {
    expect(angry(posts, 4)).toHaveLength(2);
    expect(angry(posts, 6)).toEqual([]);
    expect(items(posts, "post", 7).map((v) => [v.data["postedAs"], v.data["sharedText"]])).toEqual([["Brooke Ellison", "Guess who didn't get it. Guess who did. Unbelievable."]]);
    expect(angry(posts, 8).map((v) => v.data["state"])).toEqual(["deleted", "deleted"]);
    expect(items(posts, "holder").map((v) => v.data["holder"])).toEqual([ns("char.kendra")]);
  });

  it("the Columbus tip leads to a Pruitt Towing driver, whom Wade called 20 minutes before", () => {
    const tip = items(falseTip, "tip").find((v) => /Columbus/.test(String(v.data["tip"])))!;
    expect(tip.data["name"]).toBeNull();
    expect(items(falseTip, "subscriber").find((v) => v.data["number"] === tip.data["from"])!.data["subscriber"]).toBe(ns("char.driver_b"));
    const calls = items(falseTip, "call").filter((v) => v.data["to"] === tip.data["from"] && v.data["result"] === "answered");
    expect(calls.map((v) => tip.eventTime! - v.eventTime!)).toEqual([20]);
  });

  it("Lyle's tip names neither Ruth nor the cabin; he does, and Daniel is found", () => {
    const tip = items(lyle, "tip").find((v) => v.data["name"] === "Lyle Hatcher")!;
    expect(String(tip.data["tip"])).not.toMatch(/Ruth|Kessler/);
    expect(lyle.player.ended?.outcome).toBe(ns("outcome.rescued_ring_intact"));
  });

  it("the traveler calls on Day 1 without an appeal, and no other tip says where Daniel is", () => {
    const s = run(rt, [{ type: "wait", minutes: at(1, 19) } as never]);
    expect(items(s, "tip").filter((v) => /5:40/.test(String(v.data["tip"]))).map((v) => v.eventTime)).toEqual([at(1, 18) + 30]);
    expect(items(s, "tip").some((v) => /Columbus|cabin/.test(String(v.data["tip"])))).toBe(false);
  });

  it("the logs are valid", () => {
    for (const s of [posts, falseTip, lyle, canvass]) expect(validateRun(rt.baked, s).filter((f) => f.severity === "error")).toEqual([]);
  });
});
