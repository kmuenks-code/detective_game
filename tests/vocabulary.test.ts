import { describe, expect, it } from "vitest";
import { buildCase, type RawCaseFiles } from "../engine/load/case-package";
import type { LoadError } from "../engine/load/errors";
import { EVENT_TYPE_REGISTRY, isImplemented, suggest } from "../engine/subsystems/vocabulary";
import { fileData, formatErrors, loadRaw, loadStandardActions, loadWorldRules, toyRaw } from "./helpers";

/** Checked vocabulary (milestone 4): names in case data must be registered by some subsystem. */

const ENT = "world/entities.json";
const EVENTS = "truth/events.json";

function errorsOf(mutate: (raw: RawCaseFiles) => void): LoadError[] {
  const raw = toyRaw();
  mutate(raw);
  const r = buildCase(raw, loadWorldRules(), undefined, loadStandardActions());
  expect(r.ok, "expected the mutated case to fail to load").toBe(false);
  return r.ok ? [] : r.errors;
}
function expectError(list: readonly LoadError[], file: string, path: string, message: RegExp) {
  const hit = list.find((e) => e.file === file && e.path === path && message.test(e.message));
  expect(hit, `nothing at ${file}: ${path} matching ${message}\ngot:\n${formatErrors(list)}`).toBeDefined();
}
const entity = (raw: RawCaseFiles, id: string) => (fileData(raw, ENT).entities as { id: string; attrs: Record<string, unknown>; links: unknown[] }[]).find((e) => e.id === id)!;

describe("checked vocabulary", () => {
  it("rejects an unknown event type, with the closest registered name", () => {
    const errs = errorsOf((raw) => (fileData(raw, EVENTS).events[2].type = "vehicle_takn"));
    expectError(errs, EVENTS, "events[2].type", /Unknown event type "vehicle_takn" \(did you mean "vehicle_taken"\?\)/);
  });

  it("rejects unknown attributes and attribute values that don't fit", () => {
    const errs = errorsOf((raw) => {
      entity(raw, "case-000:veh.van").attrs["body"] = "van";
      entity(raw, "case-000:src.main_st_camera").attrs["quality"] = 2;
    });
    expectError(errs, ENT, "entities[6].attrs.body", /Unknown attribute "body" for a vehicle \(did you mean "bodyType"\?\)/);
    expectError(errs, ENT, "entities[10].attrs.quality", /attrs\.quality/);
  });

  it("checks attributes per source type: a plate reader has no quality", () => {
    const errs = errorsOf((raw) => {
      const cam = entity(raw, "case-000:src.main_st_camera");
      cam.attrs["sourceType"] = "plate_reader";
    });
    expectError(errs, ENT, "entities[10].attrs.quality", /Unknown attribute "quality" for a plate_reader source/);
  });

  it("rejects unknown source types and sources without one", () => {
    const errs = errorsOf((raw) => {
      entity(raw, "case-000:src.main_st_camera").attrs["sourceType"] = "cctvv";
      delete entity(raw, "case-000:src.bakery_camera").attrs["sourceType"];
    });
    expectError(errs, ENT, "entities[10].attrs.sourceType", /Unknown source type "cctvv" \(did you mean "cctv"\?\)/);
    expectError(errs, ENT, "entities[7].attrs", /A source needs attrs\.sourceType/);
  });

  it("rejects unknown link types and links between the wrong kinds", () => {
    const errs = errorsOf((raw) => {
      entity(raw, "case-000:veh.van").links.push({ rel: "registred_to", to: "case-000:org.bakery" });
      entity(raw, "case-000:veh.van").links.push({ rel: "covers", to: "case-000:loc.bakery" });
    });
    expectError(errs, ENT, "entities[6].links[1].rel", /Unknown link type "registred_to" \(did you mean "registered_to"\?\)/);
    expectError(errs, ENT, "entities[6].links[2].rel", /"covers" links go from source, not from a vehicle/);
  });

  it("rejects unknown subsystems in the manifest", () => {
    const errs = errorsOf((raw) => fileData(raw, "manifest.json").subsystems.push("phones"));
    expectError(errs, "manifest.json", "subsystems[14]", /Unknown subsystem "phones" \(did you mean "phone"\?\)/);
  });

  it("warns when the case uses names of a built subsystem the manifest doesn't list", () => {
    const raw = toyRaw();
    const m = fileData(raw, "manifest.json");
    m.subsystems = m.subsystems.filter((s: string) => s !== "vehicles");
    const c = loadRaw(raw);
    expect(c.warnings).toEqual([expect.objectContaining({ file: "manifest.json", message: expect.stringMatching(/subsystem "vehicles" reads \(attrs\.bodyType, attrs\.color, attrs\.plate, link registered_to, sourceType vehicle_registry, vehicle_pass\)/) })]);
  });

  it("lists names owned by subsystems that aren't built yet, without complaint", () => {
    const raw = toyRaw();
    fileData(raw, "truth/events.json").events.push({ id: "case-000:evt.post", t: -100, type: "social_post", actors: ["case-000:char.neighbor"], tags: ["background"] });
    const c = loadRaw(raw);
    expect(c.warnings).toEqual([]);
    const awaiting = Object.entries(c.vocabularyUse).filter(([owner]) => !isImplemented(owner));
    expect(awaiting).toEqual([["social", ["social_post"]]]);
  });

  it("checks that concealed people are actors of the event", () => {
    const errs = errorsOf((raw) => (fileData(raw, EVENTS).events[3].concealed = ["case-000:char.neighbor"]));
    expectError(errs, EVENTS, "events[3].concealed[0]", /actor/);
  });

  it("registers each name once, and every event type says how it places its actors", () => {
    for (const [name, { def }] of EVENT_TYPE_REGISTRY) {
      expect(["colocated", "movement", "remote"], name).toContain(def.presence);
      expect(def.doc.length, name).toBeGreaterThan(5);
    }
  });

  it("suggests by edit distance, then by prefix, else lists a short vocabulary", () => {
    expect(suggest("sightng", ["sighting", "struggle"])).toBe(' (did you mean "sighting"?)');
    expect(suggest("body", ["bodyType", "color", "make", "plate"])).toBe(' (did you mean "bodyType"?)');
    expect(suggest("zzzzzz", ["a1", "b2"])).toBe(" (known: a1, b2)");
  });
});
