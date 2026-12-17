import { describe, expect, it } from "vitest";
import type { EntityId } from "../engine/model/ids";
import { act, availableActions, startGame, step } from "../engine/runtime/game";
import { fileData, I, run, toyRaw, toyRuntime, V, WAIT } from "./helpers";

const NS = "case-000";
const loc = (s: string) => `${NS}:loc.${s}`;
const VAN = `${NS}:veh.van` as EntityId;

describe("starting a case", () => {
  const rt = toyRuntime();
  const s = startGame(rt);

  it("opens at T0 at the start location, knowing the briefing's entities", () => {
    expect(s.player.clock).toBe(0);
    expect(s.player.location).toBe(loc("station"));
    expect(s.player.visited).toEqual([loc("station")]);
    expect(s.player.knownEntities).toContain(VAN);
    expect(s.player.knownEntities).toContain(loc("station"));
    expect(s.player.knownEntities).not.toContain(`${NS}:src.bakery_camera`);
  });

  it("sets counters and entity locations from the case", () => {
    expect(s.world.counters).toEqual({ [`${NS}:ctr.alert`]: 0 });
    expect(s.world.entityLocations[VAN]).toBe(loc("river_lot"));
  });
});

describe("action costs and travel", () => {
  const rt = toyRuntime();

  it("an on-site action adds travel from the player's location to the world-rules cost", () => {
    const s = run(rt, [V(loc("bakery"))]);
    expect(s.player.clock).toBe(8 + 20); // station → bakery 8, visit 20
    expect(s.player.location).toBe(loc("bakery"));
    expect(s.player.visited).toContain(loc("bakery"));
    expect(s.player.log[0]).toMatchObject({ startedAt: 0, at: 28, result: "ok" });
  });

  it("travel follows the road graph's shortest path; staying put costs no travel", () => {
    // No station ↔ impound entry: station → main street 6, → river lot 6, → impound lot 20.
    const s = run(rt, [V(loc("impound_lot")), V(loc("impound_lot"))]);
    expect(s.player.clock).toBe(32 + 20 + 20);
  });

  it("places with no road between them take the world default", () => {
    const raw = toyRaw();
    const t = fileData(raw, "world/travel.json");
    t.travel = t.travel.filter((e: { between: string[] }) => !e.between.includes(loc("impound_lot")));
    const s = run(toyRuntime(raw), [V(loc("impound_lot"))]);
    expect(s.player.clock).toBe(15 + 20);
  });

  it("untargeted and off-site actions cost only their time", () => {
    expect(run(rt, [I(`${NS}:char.owner`)]).player.clock).toBe(15);
  });

  it("a case can override an action time with an in-world reason", () => {
    const raw = toyRaw();
    fileData(raw, "overrides/retention.json").overrides.push({ rule: "actionTimes.visit", value: 5, reason: "Everything in this town is a short walk." });
    expect(run(toyRuntime(raw), [V(loc("bakery"))]).player.clock).toBe(8 + 5);
  });

  it("visiting a place reveals cameras covering it and things there", () => {
    const s = run(rt, [V(loc("bakery")), V(loc("river_lot"))]);
    expect(s.player.knownEntities).toContain(`${NS}:src.bakery_camera`);
    expect(s.player.knownLocations[VAN]).toBe(loc("river_lot"));
  });
});

describe("available actions", () => {
  const rt = toyRuntime();

  it("lists standard actions with known targets, costs and travel to places", () => {
    const offers = availableActions(rt, startGame(rt));
    // Untargeted records actions (plate searches, registration lookups) are always on offer; the
    // footage request waits until a camera is known, and no plate reader exists in this case.
    expect(offers.map((o) => o.id)).toEqual([
      "campaign:act.arrest",
      "campaign:act.business_search",
      "campaign:act.canvass",
      "campaign:act.check_institutions",
      "campaign:act.check_tickets",
      "campaign:act.court_search",
      "campaign:act.filing_search",
      "campaign:act.find_accounts",
      "campaign:act.find_person",
      "campaign:act.interview",
      "campaign:act.license_lookup",
      "campaign:act.media_appeal",
      "campaign:act.number_lookup",
      "campaign:act.numbers_of",
      "campaign:act.police_check",
      "campaign:act.police_log",
      "campaign:act.police_vehicle_check",
      "campaign:act.professional_license",
      "campaign:act.property_search",
      "campaign:act.reference_sample",
      "campaign:act.registration_lookup",
      "campaign:act.request_financial_records",
      "campaign:act.search_place",
      "campaign:act.search_plate_reads",
      "campaign:act.search_posts",
      "campaign:act.vehicles_by_owner",
      "campaign:act.visit",
    ]);
    const visit = offers.find((o) => o.id === "campaign:act.visit")!;
    expect(visit.timeCost).toBe(20);
    expect(visit.targets).toContainEqual({ id: loc("bakery"), travelMinutes: 8 });
    expect(visit.targets).toContainEqual({ id: loc("station"), travelMinutes: 0 });
  });

  it("offers a records request once a matching source is known", () => {
    const offers = availableActions(rt, run(rt, [V(loc("bakery"))]));
    const req = offers.find((o) => o.id === "campaign:act.request_footage")!;
    expect(req).toMatchObject({ timeCost: 15, processingTime: 120, needsWindow: true, authorization: ["consent", "subpoena"] });
    expect(req.targets).toEqual([
      {
        id: `${NS}:src.bakery_camera`,
        bases: [
          { kind: "consent", from: `${NS}:org.bakery`, minutes: 240 },
          { kind: "subpoena", minutes: 240, minCitations: 1 },
        ],
      },
    ]);
  });
});

describe("rejected commands leave the state unchanged", () => {
  const rt = toyRuntime();
  const s = startGame(rt);
  const rejects = (cmd: Parameters<typeof act>[2], message: RegExp) => {
    const r = act(rt, s, cmd);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join("\n")).toMatch(message);
    expect(r.state).toBe(s);
  };

  it("unknown or unmet targets", () => {
    rejects({ action: "campaign:act.visit" as never }, /needs a target/);
    rejects({ action: "campaign:act.visit" as never, target: `${NS}:loc.nowhere` as never }, /Unknown target/);
    rejects({ action: "campaign:act.interview" as never, target: loc("bakery") as never }, /can't be aimed at/);
    rejects({ action: "campaign:act.media_appeal" as never }, /needs a target/);
    rejects({ action: "campaign:act.find_accounts" as never, target: loc("bakery") as never }, /takes no target/);
    rejects({ action: "case-000:act.nope" as never }, /not an action in this case/);
  });

  it("records requests need a source the player knows, a past window and a legal basis", () => {
    const at = run(rt, [V(loc("bakery"))]);
    const cam = `${NS}:src.bakery_camera`;
    const org = { authorization: "consent", consentFrom: `${NS}:org.bakery` };
    const bad = (cmd: object, message: RegExp) => {
      const r = step(rt, at, { type: "act", action: "campaign:act.request_footage", target: cam, citations: [], ...cmd } as never);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.join("\n")).toMatch(message);
    };
    bad({ ...org }, /needs a time window/);
    bad({ ...org, window: { from: 0, to: 600 } }, /into the future/);
    bad({ window: { from: -60, to: 0 } }, /needs a legal basis/);
    bad({ authorization: "warrant", window: { from: -60, to: 0 } }, /can't be done under "warrant"/);
    bad({ authorization: "consent", window: { from: -60, to: 0 } }, /needs someone's consent/);
    bad({ authorization: "consent", consentFrom: `${NS}:char.owner`, window: { from: -60, to: 0 } }, /hasn't agreed/);
    bad({ authorization: "subpoena", window: { from: -60, to: 0 }, citations: [`${NS}:ev.r9_1`] }, /don't hold evidence/);
  });

  it("malformed commands", () => {
    const r = step(rt, s, { type: "wait", minutes: -5 } as never);
    expect(r.ok).toBe(false);
  });
});

describe("on-site actions at things go where the player last saw them", () => {
  const raw = toyRaw();
  raw.files = [
    ...raw.files,
    {
      path: "actions/extra.json",
      data: {
        actions: [
          { id: `${NS}:act.examine`, label: "Examine", subsystem: "interviews", timeCost: 10, target: { kinds: ["vehicle"] }, onSite: true, resolve: "interview" },
        ],
      },
    },
  ];
  const rt = toyRuntime(raw);
  const EXAMINE = { type: "act", action: `${NS}:act.examine`, target: VAN, citations: [] } as never;

  it("needs a known location first", () => {
    const r = step(rt, startGame(rt), EXAMINE);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/don't know where/);
  });

  it("finds the thing where it was seen", () => {
    const s = run(rt, [V(loc("river_lot")), EXAMINE]);
    // station → river lot is 12 through main street (6 + 6), then the visit's 20.
    expect(s.player.log[1]).toMatchObject({ result: "ok", startedAt: 32, at: 42 });
  });

  it("comes up empty if the thing was moved, and forgets where it was", () => {
    // Interviewing the employee alarms them; 60 minutes later they move the van home.
    const s = run(rt, [V(loc("river_lot")), I(`${NS}:char.employee`), V(loc("bakery")), WAIT(60), EXAMINE]);
    expect(s.world.entityLocations[VAN]).toBe(loc("employee_home"));
    expect(s.player.log.at(-1)).toMatchObject({ result: "not_there" });
    expect(s.player.location).toBe(loc("river_lot"));
    expect(s.player.knownLocations[VAN]).toBeUndefined();
  });
});
