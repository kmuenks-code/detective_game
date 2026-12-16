import { describe, expect, it } from "vitest";
import { readCaseDir } from "../compiler/read-case";
import { validateRun } from "../compiler/validate/run";
import { GENERATORS } from "../engine/generators/registry";
import type { RawCaseFiles } from "../engine/load/case-package";
import { isGeneratedId } from "../engine/model/ids";
import type { Character } from "../engine/model/character";
import type { WorldEvent } from "../engine/model/event";
import type { Command } from "../engine/runtime/commands";
import type { GameState } from "../engine/runtime/game";
import { Session } from "../engine/session";
import { bakeRaw, fileData, loadErrors, loadRaw, run, toyRaw, toyRuntime, V, WAIT } from "./helpers";
import { bakeCase } from "../engine/bake/bake";

/** Police records (milestone 8d): reports, calls, tickets, tows and warrants, by person, vehicle and place. */

const id = (s: string) => `case-000:${s}`;
const VAN = id("veh.van");
const ACT = (action: string, target: string, extra: object = {}): Command => ({ type: "act", action: `campaign:act.${action}`, target, citations: [], ...extra }) as never;
const held = (s: GameState, subtype?: string) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.category === "police_records" && (subtype === undefined || v.subtype === subtype));
const field = (session: Session, who: string, f: string) => session.personPage(who)!.sections.flatMap((x) => x.fields).find((x) => x.id === f)!;

const rt = toyRuntime();
const baked = rt.baked;
const police = baked.events.filter((e) => baked.generatedBy.get(e.id) === id("gen.police_calls"));

describe("checking a person", () => {
  it("finds an outstanding warrant, and says when one was cleared", () => {
    const s = run(rt, [ACT("police_check", id("char.employee"))]);
    expect(held(s)).toMatchObject([{ subtype: "arrest_warrant", data: { person: id("char.employee"), charge: "Failure to appear", status: "outstanding" } }]);
    expect(field(new Session(rt, s), id("char.employee"), "warrants").values).toHaveLength(1);
    const raw = toyRaw();
    fileData(raw, "truth/public.json").events.find((e: { type: string }) => e.type === "arrest_warrant").tEnd = "D-30 09:00";
    expect(held(run(toyRuntime(raw), [ACT("police_check", id("char.employee"))]))[0]!.data["status"]).toBe("cleared");
  });

  it("finds the reports that name them, whoever filed them, and fills their page", () => {
    const s = run(rt, [ACT("police_check", id("char.owner"))]);
    expect(held(s, "incident")).toMatchObject([{ data: { offense: "Vehicle theft", reportedBy: "Toy Owner", victims: ["Toy Owner"], plate: "TOY-001", status: "open" }, locations: [id("loc.bakery")] }]);
    expect(field(new Session(rt, s), id("char.owner"), "incidents").values.length).toBeGreaterThan(0);
    expect(validateRun(baked, s)).toEqual([]);
  });

  it("finds a stranger's calls the same way", () => {
    const call = police.find((e) => e.type === "service_call" && e.actors.some((a) => a.includes(":char.")))!;
    const who = baked.entities.get(call.actors[0]!) as Character;
    const s = run(rt, [{ type: "act", action: "campaign:act.find_person", query: { name: who.name }, citations: [] } as never, ACT("police_check", who.id)]);
    expect(held(s, "service_call").map((v) => [v.eventTime, v.data["caller"], v.data["nature"]])).toContainEqual([call.t, who.name, call.payload["nature"]]);
    expect(validateRun(baked, s)).toEqual([]);
  });
});

describe("checking a vehicle", () => {
  it("finds the report, then the tow, which says where it is now", () => {
    const before = run(rt, [ACT("police_vehicle_check", VAN)]);
    expect(held(before).map((v) => v.subtype)).toEqual(["incident"]);
    const after = run(rt, [WAIT(1500), ACT("police_vehicle_check", VAN)]);
    expect(held(after, "tow")).toMatchObject([{ data: { plate: "TOY-001", from: id("loc.river_lot"), to: id("loc.impound_lot") } }]);
    expect(after.player.knownLocations).toMatchObject({ [VAN]: id("loc.impound_lot") });
    expect(validateRun(baked, after)).toEqual([]);
  });

  it("an old ticket doesn't override what the player has seen since", () => {
    const raw = toyRaw();
    const BAKERY = id("loc.bakery");
    fileData(raw, "truth/public.json").events.push({ id: id("evt.ticket"), t: "D-5 12:00", type: "parking_ticket", actors: [VAN], location: BAKERY, payload: { violation: "Parked too long", fine: 30 }, tags: ["background"] });
    const ticketed = toyRuntime(raw);
    const s = run(ticketed, [ACT("police_vehicle_check", VAN)]);
    expect(held(s, "parking_ticket")).toMatchObject([{ data: { plate: "TOY-001", violation: "Parked too long", fine: 30 } }]);
    expect(s.player.knownLocations).toMatchObject({ [VAN]: BAKERY });
    // They have been to the bakery, and it isn't there.
    const went = run(ticketed, [V(BAKERY), ACT("police_vehicle_check", VAN)]);
    expect(went.player.knownLocations).not.toMatchObject({ [VAN]: BAKERY });
  });

  it("a tow nobody in the police ordered isn't on file", () => {
    const raw = toyRaw();
    delete fileData(raw, "behaviors/schedule.json").schedule[0].effects[0].events[0].payload.orderedBy;
    expect(held(run(toyRuntime(raw), [WAIT(1500), ACT("police_vehicle_check", VAN)]), "tow")).toEqual([]);
  });
});

describe("the log of a place", () => {
  const LOT = id("loc.river_lot");

  it("has the calls, reports and tickets there in the window, and names nobody new", () => {
    const window = { from: -20 * 1440, to: 0 };
    const s = run(rt, [ACT("police_log", LOT, { window })]);
    const there = police.filter((e) => e.location === LOT && e.t <= 0);
    expect(there.length).toBeGreaterThan(5);
    expect(held(s).map((v) => v.eventTime).sort()).toEqual(there.map((e) => e.t).sort());
    expect(new Set(held(s).map((v) => v.subtype))).toContain("parking_ticket");
    const start = run(rt, []).player.knownEntities;
    expect(s.player.knownEntities.filter((x) => !start.includes(x) && /:(char|veh|phone)\./.test(x))).toEqual([]);
    expect(validateRun(baked, s)).toEqual([]);
    const none = run(rt, [ACT("police_log", LOT, { window: { from: there[0]!.t + 1, to: there[0]!.t + 1 } })]);
    expect(held(none)).toEqual([]);
  });
});

describe("calls and phones", () => {
  it("a call to the police is in the dispatch log and on the caller's phone records", () => {
    const call = police.find((e) => e.type === "service_call" && e.t < -60 && e.actors.length === 2)!;
    const [who, phone] = call.actors as unknown as [string, string];
    const s0 = run(rt, [{ type: "act", action: "campaign:act.find_person", query: { name: (baked.entities.get(who) as Character).name }, citations: [] } as never, ACT("police_check", who), ACT("numbers_of", who)]);
    const mine = held(s0, "service_call").find((v) => v.eventTime === call.t)!;
    expect(mine).toBeDefined();
    const s = run(rt, [ACT("request_call_records", phone, { window: { from: call.t - 10, to: call.t + 10 }, authorization: "subpoena", citations: [mine.id] }), { type: "wait", until: "inbox" }, { type: "wait", until: "inbox" }], {}, s0);
    const row = Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.subtype === "call" && v.eventTime === call.t);
    expect(row).toMatchObject([{ data: { to: "911" } }]);
    expect(validateRun(baked, s)).toEqual([]);
  });
});

describe("ordinary activity", () => {
  it("agrees with the plate readers and cameras: a ticketed car came by shortly before and is nowhere else then", () => {
    const tickets = police.filter((e) => e.type === "parking_ticket");
    expect(tickets.length).toBeGreaterThan(1);
    const passes = (car: string): WorldEvent[] => baked.events.filter((e) => e.type === "vehicle_pass" && e.actors[0] === car);
    for (const t of tickets) {
      const seen = passes(t.actors[0]!);
      expect(seen.some((p) => p.t < t.t && p.t >= t.t - 180)).toBe(true);
      const travel = baked.travel.find((x) => (x.between as string[]).includes(t.location!) && (x.between as string[]).includes(id("loc.main_street")))!.minutes;
      for (const p of seen.filter((x) => x.location === id("loc.main_street"))) expect(Math.abs(p.t - t.t)).toBeGreaterThanOrEqual(travel);
    }
  });

  it("stays away from cameras, and needs the police records", () => {
    const raw = toyRaw();
    fileData(raw, "generators/public.json").generators[0].places[0].location = id("loc.main_street");
    const r = bakeCase(loadRaw(raw));
    expect(r.ok ? [] : r.errors.map((e) => e.message)).toEqual([expect.stringMatching(/camera covers/)]);
    const twice = toyRaw();
    const { places } = fileData(twice, "generators/public.json").generators[0];
    places.push({ ...places[0] });
    expect(loadErrors(twice).map((e) => e.message)).toContainEqual(expect.stringMatching(/listed twice/));
    expect(GENERATORS.police_activity.schema.safeParse({ id: id("gen.x"), type: "police_activity", window: { from: 0, to: 1 }, places: [{ location: id("loc.bakery") }], callers: 1 }).success).toBe(false);
  });

  it("changes with the seed; adding a place changes nothing elsewhere", () => {
    const raw = toyRaw();
    fileData(raw, "generators/public.json").generators[0].places.pop();
    const others = (evts: readonly WorldEvent[]) => evts.filter((e) => e.location === id("loc.river_lot") && ["service_call", "parking_ticket"].includes(e.type)).map((e) => [e.t, e.type, e.payload]);
    const less = bakeRaw(raw);
    expect(others(less.events)).toEqual(others(baked.events));
    expect(others(bakeRaw(toyRaw(), { seed: "other" }).events)).not.toEqual(others(baked.events));
    expect(police.every((e) => isGeneratedId(e.id))).toBe(true);
  });
});

describe("a case that opens with a report (data only)", () => {
  const raw = JSON.parse(JSON.stringify(readCaseDir("cases/case-002").raw)) as RawCaseFiles;
  const rt2 = toyRuntime(raw);

  it("holds the report and the 911 call from the first minute", () => {
    const s = run(rt2, []);
    expect(held(s).map((v) => [v.subtype, v.data["offense"] ?? v.data["nature"], v.data["victims"] ?? v.data["caller"]])).toEqual([
      ["service_call", "Cyclist hurt on the road", "Toy Motorist"],
      ["incident", "Hit and run", ["Toy Cyclist"]],
    ]);
    expect(field(new Session(rt2, s), "case-002:char.cyclist", "incidents").values.map((v) => v.text)).toEqual([expect.stringMatching(/Hit and run/)]);
    expect(validateRun(rt2.baked, s)).toEqual([]);
  });
});
