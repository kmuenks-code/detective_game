import { describe, expect, it } from "vitest";
import { validateRun } from "../compiler/validate/run";
import type { Command } from "../engine/runtime/commands";
import { availableActions, step, type GameState, type Runtime } from "../engine/runtime/game";
import { expectNoErrors, fileData, loadErrors, requests, rulesCopy, run, toyRaw, toyRuntime, V, WAIT } from "./helpers";
import { bakeRaw } from "./helpers";
import { makeRuntime } from "../engine/runtime/game";

/** Search operations (milestone 8f) on the toy case: a river bank with a shed, and something lying about. */

const id = (s: string) => `case-000:${s}`;
const BANK = id("loc.river_bank");
const INBOX: Command = { type: "wait", until: "inbox" };
const search = (unit: string, hours: number): Command => ({ type: "act", action: "campaign:act.area_search", target: BANK, query: { unit, hours: String(hours) }, citations: [] }) as never;
const reports = (s: GameState) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.category === "search_ops" && v.subtype === "area");
const found = (s: GameState) => [...new Set(reports(s).flatMap((v) => v.data["found"] as string[]))].sort();

const rt = toyRuntime();
const atLot = run(rt, [V(id("loc.river_lot"))]);

/** With every chance set to `p`. */
function withChance(p: number, weather?: object[]): Runtime {
  const rules = rulesCopy();
  for (const t of Object.values(rules.search.chance)) for (const u of Object.keys(t)) t[u] = p;
  const raw = toyRaw();
  if (weather) fileData(raw, "manifest.json").weather = weather;
  return makeRuntime(bakeRaw(raw, { rules }));
}

describe("an area", () => {
  it("is known once the player has been where it begins; a visit shows nothing of what is in it", () => {
    expect(run(rt, []).player.knownEntities).not.toContain(BANK);
    expect(atLot.player.knownEntities).toContain(BANK);
    const there = run(rt, [V(BANK)], {}, atLot);
    for (const x of ["loc.boat_shed"]) expect(there.player.knownEntities).not.toContain(id(x));
  });

  it("can't simply be searched like a room", () => {
    const places = availableActions(rt, atLot).find((o) => o.id === "campaign:act.search_place")!.targets!.map((t) => t.id);
    expect(places).not.toContain(BANK);
    expect(availableActions(rt, atLot).find((o) => o.id === "campaign:act.area_search")!.targets!.map((t) => t.id)).toEqual([BANK]);
  });
});

describe("a search", () => {
  it("takes the hours it was given, and finds what is there: the shed, whether it was used lately, and the plate", () => {
    const sure = withChance(1);
    const s = run(sure, [V(id("loc.river_lot")), search("dogs", 2), INBOX]);
    expect(requests(s).at(-1)!.at).toBe(s.player.log.at(-1)!.at + 120);
    expect(found(s)).toEqual([id("loc.boat_shed"), id("obj.number_plate")]);
    const shed = Object.values(s.player.evidence).map((e) => e.item).find((v) => v.subtype === "building")!;
    expect(shed.data).toMatchObject({ building: id("loc.boat_shed"), used: "lately" });
    // It says so, not by whom.
    expect(shed.characters).toEqual([]);
    expect(s.player.knownLocations[id("obj.number_plate") as never]).toBe(BANK);
    expectNoErrors(validateRun(sure.baked, s));
  });

  it("that finds nothing says what was done, and that it rules nothing out", () => {
    const never = withChance(0);
    const s = run(never, [V(id("loc.river_lot")), search("ground_team", 4), INBOX]);
    expect(reports(s)[0]!.data).toMatchObject({ found: [], unit: "ground_team", hours: 4, note: expect.stringMatching(/doesn't rule the area out/) });
    expect(requests(s).at(-1)!.notes).toEqual([{ code: "search_empty" }]);
    // The empty record names nothing the player didn't know.
    for (const x of ["loc.boat_shed", "obj.number_plate"]) expect(JSON.stringify(s.player)).not.toContain(id(x));
    expectNoErrors(validateRun(never.baked, s));
  });

  it("goes by the weather of each hour: no drone flies in snow", () => {
    const s = run(withChance(1, [{ from: 0, is: "snow" }]), [V(id("loc.river_lot")), search("drone", 8), INBOX]);
    expect(found(s)).toEqual([]);
    const clearing = run(withChance(1, [{ from: 0, is: "snow" }, { from: 300, is: "clear" }]), [V(id("loc.river_lot")), search("drone", 8), INBOX]);
    expect(found(clearing)).toHaveLength(2);
  });

  it("is fixed: the same hours find the same things, in one go or in parts, whatever else was done", () => {
    const whole = run(rt, [search("ground_team", 8), INBOX], {}, atLot);
    const parts = run(rt, [search("ground_team", 4), INBOX, search("ground_team", 4), INBOX], {}, atLot);
    const later = run(rt, [V(id("loc.bakery")), WAIT(30), search("ground_team", 8), INBOX], {}, atLot);
    expect(found(parts)).toEqual(found(whole));
    expect(found(later)).toEqual(found(whole));
  });

  it("uses up units: no more can go out than there are", () => {
    const out = run(rt, [search("ground_team", 4), search("ground_team", 2)], {}, atLot);
    const third = step(rt, out, search("ground_team", 2));
    expect(!third.ok && third.errors.join()).toMatch(/ground team.*out searching/);
    expect(step(rt, out, search("dogs", 2)).ok).toBe(true);
    expect(step(rt, run(rt, [INBOX], {}, out), search("ground_team", 2)).ok).toBe(true);
  });

  it("lists its choices, with the weather", () => {
    const fields = availableActions(rt, atLot).find((o) => o.id === "campaign:act.area_search")!.queryFields!;
    expect(fields.map((f) => f.options)).toEqual([["ground_team", "dogs", "drone"], ["2", "4", "8"]]);
    expect(fields[0]!.hint).toBe("Weather now: clear");
  });
});

describe("checks on case data", () => {
  it("terrain and weather are names world rules know", () => {
    const raw = toyRaw();
    fileData(raw, "world/physical.json").entities.find((e: { id: string }) => e.id === BANK).attrs.terrain = "swamp";
    fileData(raw, "manifest.json").weather.push({ from: 2000, is: "locusts" });
    const errors = loadErrors(raw).map((e) => `${e.file} ${e.message}`).join("\n");
    expect(errors).toMatch(/no search\.chance for "swamp"/);
    expect(errors).toMatch(/manifest\.json .*"locusts"/);
  });
});
