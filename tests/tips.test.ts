import { describe, expect, it } from "vitest";
import { validateCase } from "../compiler/validate";
import { validateRun } from "../compiler/validate/run";
import { TipLine } from "../engine/generators/tip-line";
import type { RawCaseFiles } from "../engine/load/case-package";
import type { Command } from "../engine/runtime/commands";
import type { GameState } from "../engine/runtime/game";
import { stateHash } from "../engine/util/hash";
import { APPEAL, bakeRaw, fileData, loadErrors, requests, run, tips, toyRaw, toyRuntime, WAIT } from "./helpers";

/** The tip line and public appeals (milestone 8e). */

const id = (s: string) => `case-000:${s}`;
const VAN = id("veh.van");
const ACT = (action: string, extra: object = {}): Command => ({ type: "act", action: `campaign:act.${action}`, citations: [], ...extra }) as never;
const tipItems = (s: GameState) => tips(s).flatMap((i) => i.evidence.map((e) => s.player.evidence[e]!.item));

/** The toy case without the rules that end it after an appeal. */
function calm(change: (raw: RawCaseFiles) => void = () => {}): RawCaseFiles {
  const raw = toyRaw();
  const file = fileData(raw, "behaviors/rules.json");
  file.rules = file.rules.filter((r: { id: string }) => r.id !== id("rule.appeal_alarms_employee"));
  change(raw);
  return raw;
}

describe("the tip line", () => {
  const rt = toyRuntime(calm());
  const s = run(rt, [WAIT(2000)]);

  it("a tip reaches the inbox by itself when the call ends, and says only what the caller said", () => {
    const tip = tipItems(s).find((v) => v.eventTime === 600)!;
    const phone = rt.baked.entities.get(id("phone.neighbor") as never)!.attrs["number"];
    expect(tip).toMatchObject({ category: "tips", subtype: "tip", source: id("src.tip_line"), data: { from: phone, name: null, tip: "The bakery's van went down Main Street in the middle of the night. I saw it." } });
    expect(tips(s).find((i) => i.evidence.includes(tip.id))!.at).toBe(603);
    // Who called is for the player to find out.
    expect(s.player.knownEntities).not.toContain(id("char.neighbor"));
    expect(tip.characters).toEqual([]);
    expect(s.world.evidenceProvenance[tip.id]!.supports).toEqual([id("fact.neighbor_saw_van")]);
    expect(validateRun(rt.baked, s)).toEqual([]);
  });

  it("the player never sees whether a tip is true", () => {
    for (const v of tipItems(s)) expect(Object.keys(v).sort()).toEqual(Object.keys(tipItems(s)[0]!).sort());
    expect(JSON.stringify(s.player)).not.toMatch(/fact\.|evt\./);
  });

  it("it can be looked up but not cited", () => {
    const tip = tipItems(s).find((v) => v.eventTime === 600)!;
    const known = { ...s, player: { ...s.player, knownEntities: [...s.player.knownEntities, id("phone.neighbor")] as never } };
    const warrant = run(rt, [ACT("request_call_records", { target: id("phone.neighbor"), window: { from: 0, to: 700 }, authorization: "subpoena", citations: [tip.id] }), WAIT(300)], {}, known);
    expect(requests(warrant).at(-1)!.notes).toEqual([{ code: "denied", by: "court", reason: "insufficient" }]);
    const named = run(rt, [ACT("number_lookup", { query: { number: String(tip.data["from"]) } })], {}, s);
    expect(named.player.knownEntities).toContain(id("char.neighbor"));
  });

  it("the caller's phone records show the call to the tip line's number", () => {
    const owner = { ...s, player: { ...s.player, knownEntities: [...s.player.knownEntities, id("phone.neighbor")] as never } };
    const consented = { ...owner, player: { ...owner.player, consents: [{ from: id("char.neighbor"), source: id("phone.neighbor"), at: 0 }] as never } };
    const got = run(rt, [ACT("request_call_records", { target: id("phone.neighbor"), window: { from: 590, to: 610 }, authorization: "consent", consentFrom: id("char.neighbor") }), { type: "wait", until: "inbox" }], {}, consented);
    const row = Object.values(got.player.evidence).map((e) => e.item).find((v) => v.subtype === "call" && v.eventTime === 600);
    expect(row!.data).toMatchObject({ to: "555-0190", minutes: 3 });
  });

  it("waiting for records waits for records, not for tips", () => {
    const filed = run(rt, [ACT("search_plate_reads", { window: { from: -600, to: -400 }, query: { plate: "TOY-001" } }), WAIT(500)]);
    expect(requests(filed)).toHaveLength(1);
    const none = run(rt, [WAIT(700)]);
    expect(tips(none).length).toBeGreaterThan(0);
    expect(() => run(rt, [{ type: "wait", until: "inbox" }], {}, none)).toThrow(/Nothing is on its way/);
  });
});

describe("ordinary tips", () => {
  const baked = bakeRaw(calm());
  const appeal = (t: number, about: string) => ({ id: id("evt.appeal"), t, type: "public_appeal", actors: [], payload: { about }, tags: [], facts: [], conveys: [] }) as never;

  it("describe cars that really passed, or nothing in particular", () => {
    let seen = 0;
    for (const seed of ["a", "b", "c", "d"]) {
      const b = bakeRaw(calm(), { seed });
      for (const { call, saw } of TipLine.of(b).calls(0, 2880, [appeal(0, VAN)])) {
        expect(call.conveys).toEqual([]);
        if (!saw) continue;
        seen++;
        const car = b.entities.get(saw.actors[0]!)!;
        expect(String(call.payload["claim"])).toContain(String(car.attrs["color"]));
        expect(saw.t).toBeLessThan(call.t);
        expect(b.generatedEntities).toContain(car);
      }
    }
    expect(seen).toBeGreaterThan(5);
  });

  it("an appeal brings more of them, about what was asked; a second one doesn't stack", () => {
    let [quiet, loud] = [0, 0];
    for (const seed of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
      const line = TipLine.of(bakeRaw(calm(), { seed }));
      quiet += line.calls(0, 2880, []).length;
      const asked = line.calls(0, 2880, [appeal(0, VAN)]);
      loud += asked.length;
      expect(line.calls(0, 2880, [appeal(0, VAN), appeal(1, VAN)]).map((c) => c.call)).toEqual(asked.map((c) => c.call));
    }
    expect(loud / quiet).toBeGreaterThan(2);
    expect(loud / quiet).toBeLessThan(4.5);
    const about = TipLine.of(baked).calls(0, 2880, [appeal(0, id("char.owner"))]);
    expect(about.every((c) => String(c.call.payload["claim"]).includes(`{${id("char.owner")}}`))).toBe(true);
  });

  it("the same appeals bring the same tips, however the time is spent", () => {
    const rt = toyRuntime(calm());
    const [once, steps] = [run(rt, [APPEAL, WAIT(900)]), run(rt, [APPEAL, WAIT(400), WAIT(500)])];
    expect(tipItems(steps)).toEqual(tipItems(once));
    expect(stateHash(run(rt, [APPEAL, WAIT(900)]))).toBe(stateHash(once));
    expect(validateRun(rt.baked, once)).toEqual([]);
  });
});

describe("checks on tips", () => {
  const withTip = (event: object, raw = calm()) => {
    fileData(raw, "behaviors/schedule.json").schedule[1].effects[0].events[0] = {
      id: id("evt.neighbor_tip"), duration: 3, type: "tip_call", actors: [id("char.neighbor"), id("phone.neighbor")], tags: ["coincidental"], ...event,
    };
    return raw;
  };

  it("callers know what they claim, or lie with it", () => {
    const raw = withTip({ payload: { claim: "The van is at the river." }, conveys: [id("fact.van_at_river_lot")] });
    expect(validateCase(bakeRaw(raw)).map((f) => f.message).join("\n")).toMatch(/van_at_river_lot/);
  });

  it("names need a token, and times can't be filled in", () => {
    const raw = withTip({ payload: { claim: "Ask the Neighbor about it. Around {time}." } });
    const text = loadErrors(raw).map((e) => `${e.path}: ${e.message}`).join("\n");
    expect(text).toMatch(/payload\.claim: "Neighbor" is a character's name/);
    expect(text).toMatch(/"\{time\}" means nothing here/);
  });

  it("false tips stay within the noise budget", () => {
    const raw = withTip({ payload: { claim: "I know who was home all night." }, conveys: [id("fact.employee_home_all_night")] });
    fileData(raw, "knowledge/neighbor.json").knowledge[0].entries.push({ factId: id("fact.employee_home_all_night"), belief: "false", asserts: true, disclosure: { default: "never" } });
    const budget = () => validateCase(bakeRaw(raw)).filter((f) => f.check === "noise").map((f) => f.path);
    expect(budget()).toEqual(["noise.maliciousTips"]);
    fileData(raw, "manifest.json").noise.maliciousTips = 1;
    expect(budget()).toEqual([]);
  });
});
