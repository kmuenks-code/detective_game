import { describe, expect, it } from "vitest";
import { checkProvenance } from "../compiler/validate/provenance";
import { validateRun, withRunEvents } from "../compiler/validate/run";
import type { EvId } from "../engine/model/ids";
import type { GameState } from "../engine/runtime/game";
import { readScript, run, toyRuntime } from "./helpers";

const NS = "case-000";

describe("run provenance", () => {
  const rt = toyRuntime();
  const quiet = run(rt, readScript("case-000-quiet"));
  const held = Object.keys(quiet.world.evidenceProvenance);

  it("every toy script's evidence traces back to events the source could record", () => {
    expect(held.length).toBeGreaterThan(5);
    for (const name of ["case-000-loud", "case-000-quiet", "case-000-slow", "case-000-interviews"]) {
      const s = run(rt, readScript(name));
      expect(validateRun(rt.baked, s).filter((f) => f.check === "provenance")).toEqual([]);
    }
  });

  /** A copy of the quiet run with one evidence item's hidden record changed. */
  type Hidden = GameState["world"]["evidenceProvenance"][EvId];
  const hiddenOf = (s: GameState): Hidden => s.world.evidenceProvenance[held[0]! as EvId]!;
  const tampered = (change: (h: Hidden, s: GameState) => void): string[] => {
    const s = JSON.parse(JSON.stringify(quiet)) as GameState;
    change(hiddenOf(s), s);
    return checkProvenance(withRunEvents(rt.baked, s), s).map((f) => f.message);
  };
  const someEvent = (pred: (e: (typeof rt.baked.events)[number]) => boolean) => rt.baked.events.find(pred)!.id;

  it("catches evidence that derives from no event, or from one that doesn't exist", () => {
    expect(tampered((h) => (h.derivedFrom = []))).toEqual([expect.stringMatching(/derives from no world event/)]);
    expect(tampered((h) => (h.derivedFrom = [`${NS}:evt.nothing` as never]))).toEqual([
      expect.stringMatching(/don't exist: case-000:evt\.nothing/),
    ]);
  });

  it("catches footage of a place the camera doesn't cover, or outside the window", () => {
    const elsewhere = someEvent((e) => e.type === "vehicle_pass" && e.location === `${NS}:loc.bakery` && e.t < -480);
    expect(tampered((h) => (h.derivedFrom = [elsewhere as never]))).toContainEqual(
      expect.stringMatching(/happened at no place case-000:src\.main_st_camera covers/),
    );
    const early = someEvent((e) => e.type === "vehicle_pass" && e.location === `${NS}:loc.main_street` && e.t < -600);
    expect(tampered((h) => (h.derivedFrom = [early as never]))).toEqual([expect.stringMatching(/outside the requested window/)]);
  });

  it("catches a request missing from the log and records of the future", () => {
    expect(tampered((h) => (h.requestSeq = 99))).toContainEqual(expect.stringMatching(/request #99, which isn't in the action log/));
    const later = someEvent((e) => e.type === "vehicle_pass" && e.location === `${NS}:loc.main_street` && e.t > 200);
    expect(tampered((h) => (h.derivedFrom = [later as never]))).toContainEqual(expect.stringMatching(/after the request/));
  });

  it("catches a camera record that derives from something cameras don't see", () => {
    // A phone pinging the network on the street: location data, not something a camera records.
    const ping = { id: `${NS}:evt.secret_ping`, t: -400, type: "cell_ping", actors: [`${NS}:char.employee`], location: `${NS}:loc.main_street`, tags: ["background"], facts: [], payload: {} };
    const s = JSON.parse(JSON.stringify(quiet)) as GameState;
    s.world.appendedEvents.push(ping as never);
    hiddenOf(s).derivedFrom = [ping.id as never];
    expect(checkProvenance(withRunEvents(rt.baked, s), s).map((f) => f.message)).toEqual([expect.stringMatching(/is not something .* records/)]);
  });
});
