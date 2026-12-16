import { describe, expect, it } from "vitest";
import { validateRun } from "../compiler/validate/run";
import type { Character } from "../engine/model/character";
import type { Command } from "../engine/runtime/commands";
import { makeRuntime, type GameState } from "../engine/runtime/game";
import { stateHash } from "../engine/util/hash";
import { bakeRaw, fileData, I, run, toyRaw, toyRuntime, V, WAIT } from "./helpers";

/** Canvassing (milestone 8e). */

const id = (s: string) => `case-000:${s}`;
const MAIN = id("loc.main_street");
const FLAT = id("loc.employee_home");
const NEIGHBOR = id("char.neighbor");
const CANVASS = (target: string): Command => ({ type: "act", action: "campaign:act.canvass", target, citations: [] }) as never;
const said = (s: GameState) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.subtype === "statement");
const note = (s: GameState) => s.player.log.at(-1);

describe("neighbors nobody wrote", () => {
  const b = bakeRaw();
  const made = b.generatedEntities.filter((e) => e.id.includes(":char.gen.neighbor.")) as Character[];

  it("fill the households of a place, and live there like anyone", () => {
    const at = (place: string) => made.filter((c) => c.links.some((l) => l.to === place));
    expect(at(MAIN)).toHaveLength(5); // six doors, and one is the neighbor's
    for (const c of at(MAIN)) {
      expect(c.attrs["homeAddress"]).toBe("Main Street");
      expect([...b.entities.values()].some((e) => e.kind === "phone" && e.links.some((l) => l.to === c.id))).toBe(true);
    }
    // Next to a private home they have the numbers on either side.
    expect(at(FLAT).map((c) => c.attrs["homeAddress"])).toEqual(["14 Hill Road", "10 Hill Road"]);
    expect(b.entities.get(id("char.employee") as never)!.attrs["homeAddress"]).toBe("12 Hill Road");
  });

  it("aren't made in a case that doesn't canvass", () => {
    const raw = toyRaw();
    const m = fileData(raw, "manifest.json");
    m.subsystems = m.subsystems.filter((x: string) => x !== "canvass");
    expect(bakeRaw(raw).generatedEntities.some((e) => e.id.includes(":char.gen.neighbor."))).toBe(false);
  });
});

describe("a canvass", () => {
  const rt = toyRuntime();
  const s = run(rt, [CANVASS(MAIN)]);

  it("takes an hour on the spot, and whoever is in says what they would in an interview", () => {
    expect(s.player.clock).toBe(66);
    const told = said(s).find((v) => v.source === NEIGHBOR)!;
    expect(told.data).toMatchObject({ speaker: NEIGHBOR, statement: "I saw the bakery's van go by on Main Street, around 00:30." });
    expect(s.player.knownEntities).toContain(NEIGHBOR);
    expect(s.world.evidenceProvenance[told.id]!.supports).toEqual([id("fact.neighbor_saw_van")]);
    // What needs its own question still does.
    expect(JSON.stringify(said(s))).not.toContain("toward the river");
    expect(validateRun(rt.baked, s)).toEqual([]);
  });

  it("counts: how many were tried, how many answered, how many had something to say", () => {
    expect(note(s)!.actionId).toBe("campaign:act.canvass");
    const event = s.world.appendedEvents.find((e) => e.type === "canvass")!;
    expect(event.actors.length).toBeLessThanOrEqual(6);
    expect(event.actors).toContain(NEIGHBOR);
    expect(new Set(said(s).map((v) => v.source)).size).toBeLessThanOrEqual(event.actors.length);
  });

  it("is remembered: asked again nobody repeats it, and an interview carries on from there", () => {
    const again = run(rt, [CANVASS(MAIN)], {}, s);
    expect(said(again)).toHaveLength(said(s).length);
    const talk = run(rt, [I(NEIGHBOR), { type: "interview_ask", topic: "campaign:topic.about", subject: MAIN, press: false } as never], {}, s);
    expect(said(talk)).toHaveLength(said(s).length);
  });

  it("has no luck in it, and is the same every time", () => {
    expect(stateHash(run(rt, [CANVASS(MAIN)]))).toBe(stateHash(s));
  });

  it("people who are dead, unreachable or unwilling don't answer, and nothing says why", () => {
    for (const interview of [{ unreachable: true }, { refuses: true }]) {
      const raw = toyRaw();
      fileData(raw, "world/characters.json").characters[2].interview = interview;
      const r = run(toyRuntime(raw), [CANVASS(MAIN)]);
      expect(said(r).some((v) => v.source === NEIGHBOR)).toBe(false);
      expect(r.player.knownEntities).not.toContain(NEIGHBOR);
    }
  });

  it("people at work aren't in, and may be in the evening", () => {
    // Who answers in the middle of the working day, and who in the evening, over several towns.
    let [day, evening] = [0, 0];
    for (const seed of ["a", "b", "c", "d", "e"]) {
      const raw = toyRaw();
      fileData(raw, "world/entities.json").entities[1].attrs.doors = 30;
      const r = makeRuntime(bakeRaw(raw, { seed }));
      const count = (wait: number) => run(r, [WAIT(wait), CANVASS(MAIN)]).world.appendedEvents.find((e) => e.type === "canvass")!.actors.length;
      day += count(180);
      evening += count(780);
    }
    expect(evening).toBeGreaterThan(day);
  });

  it("at a private home asks the neighbors, not the household", () => {
    const home = run(rt, [CANVASS(FLAT)], {}, { ...run(rt, []), player: { ...run(rt, []).player, knownEntities: [...run(rt, []).player.knownEntities, FLAT] as never } });
    const event = home.world.appendedEvents.find((e) => e.type === "canvass")!;
    expect(event.actors.every((a) => a.includes(".neighbor.employee_home."))).toBe(true);
  });

  it("finds the camera a visit doesn't show", () => {
    const raw = toyRaw();
    fileData(raw, "world/entities.json").entities.find((e: { id: string }) => e.id === id("src.main_st_camera")).attrs.outOfSight = true;
    const r = toyRuntime(raw);
    expect(run(r, [V(MAIN)]).player.knownEntities).not.toContain(id("src.main_st_camera"));
    expect(run(r, [CANVASS(MAIN)]).player.knownEntities).toContain(id("src.main_st_camera"));
  });

  it("ordinary neighbors only tell of cars the log has passing by", () => {
    let seen = 0;
    for (const seed of ["a", "b", "c", "d"]) {
      const raw = toyRaw();
      fileData(raw, "world/entities.json").entities[1].attrs.doors = 40;
      const r = makeRuntime(bakeRaw(raw, { seed }));
      const c = run(r, [CANVASS(MAIN)]);
      for (const v of said(c).filter((x) => x.source !== NEIGHBOR)) {
        seen++;
        const prov = c.world.evidenceProvenance[v.id]!;
        const car = r.baked.entities.get(r.baked.events.find((e) => e.id === prov.derivedFrom[1])!.actors[0]!)!;
        expect(String(v.data["statement"])).toContain(String(car.attrs["color"]));
        expect(prov.supports).toEqual([]);
      }
      expect(validateRun(r.baked, c)).toEqual([]);
    }
    expect(seen).toBeGreaterThan(3);
  });
});
