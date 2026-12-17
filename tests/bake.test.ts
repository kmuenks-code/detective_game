import { describe, expect, it } from "vitest";
import { bakeCase } from "../engine/bake/bake";
import { knowledgeKey } from "../engine/load/case-package";
import { isGeneratedId } from "../engine/model/ids";
import { bakeRaw, fileData, loadRaw, rulesCopy, toyRaw } from "./helpers";

const MAIN = "case-000:gen.main_street_traffic";

/**
 * Golden hash of case-000 baked with its manifest seed. If this changes, the baked world changed:
 * expected after editing the toy case, the world rules or a generator; a bug otherwise (for
 * example a platform difference in arithmetic). Update it only when the change is intended.
 */
const GOLDEN_HASH = "2a2ce7c8238f4c34190123103177abd8";

describe("bake", () => {
  const baked = bakeRaw();

  it("merges authored and generated events, sorted by time then id", () => {
    expect(baked.bake.authoredEvents).toBe(28);
    expect(baked.events).toHaveLength(baked.bake.authoredEvents + baked.bake.generatedEvents + baked.bake.derivedEvents);
    for (let i = 1; i < baked.events.length; i++) {
      const a = baked.events[i - 1]!;
      const b = baked.events[i]!;
      expect(a.t < b.t || (a.t === b.t && a.id < b.id)).toBe(true);
    }
  });

  it("uses the manifest seed", () => {
    expect(baked.bake.seed).toBe("case-000");
  });

  it("matches the golden hash", () => {
    expect(baked.bake.hash).toBe(GOLDEN_HASH);
  });

  it("is deterministic and independent of file order", () => {
    expect(bakeRaw().bake.hash).toBe(baked.bake.hash);
    const reversed = toyRaw();
    reversed.files = [...reversed.files].reverse();
    expect(bakeRaw(reversed).bake.hash).toBe(baked.bake.hash);
  });

  it("another seed changes the background, never the authored events", () => {
    const other = bakeRaw(toyRaw(), { seed: "something else" });
    expect(other.bake.hash).not.toBe(baked.bake.hash);
    const authored = (b: typeof baked) => b.events.filter((e) => !isGeneratedId(e.id));
    expect(authored(other)).toEqual(authored(baked));
  });

  it("gives each generator its own stream: adding one doesn't move another's pass times", () => {
    const onlyMain = toyRaw();
    const gens = fileData(onlyMain, "generators/traffic.json").generators as { id: string }[];
    fileData(onlyMain, "generators/traffic.json").generators = gens.filter((g) => g.id === MAIN);
    const times = (b: typeof baked) => b.events.filter((e) => b.generatedBy.get(e.id) === MAIN).map((e) => e.t);
    expect(times(bakeRaw(onlyMain))).toEqual(times(baked));
  });

  it("points generated ids at their generator", () => {
    const evt = baked.events.find((e) => isGeneratedId(e.id) && !baked.derivedBy.has(e.id))!;
    expect(baked.generatedBy.get(evt.id)).toMatch(/^case-000:gen\./);
    expect(baked.origins.get(evt.id)?.file).toMatch(/^generators\//);
    const veh = baked.generatedEntities[0]!;
    expect(veh.id).toMatch(/^case-000:veh\.gen\.\d{4}$/);
    expect(baked.entities.get(veh.id)).toBe(veh);
  });

  it("records when each character could first know each fact", () => {
    expect(baked.knownFrom.get(knowledgeKey("case-000:char.employee", "case-000:fact.employee_took_van"))).toBe(-415);
    expect(baked.knownFrom.get(knowledgeKey("case-000:char.neighbor", "case-000:fact.van_turned_toward_river"))).toBe(-408);
  });

  it("bakes a case without generators to just its authored events", () => {
    const raw = toyRaw();
    raw.files = raw.files.filter((f) => !f.path.startsWith("generators/"));
    const b = bakeRaw(raw);
    expect(b.bake.generatedEvents).toBe(0);
    // Plus the van's registration, which the vehicles subsystem derives from its registered_to
    // link. Five organizations have no owner in the case, so there are five more people, and seven
    // neighbors behind doors nobody wrote. Each of the fifteen has a driver's license; they and the
    // six organizations have phone service, and accounts somebody opened. The public records are
    // the six registrations, the license the neighbor was given, and their homes and old court cases.
    // The last fourteen are accounts opened on the two social platforms.
    const of = (subsystem: string) => b.events.filter((e) => b.derivedBy.get(e.id) === subsystem).length;
    expect(["vehicles", "driver_licenses", "phone", "financial", "public_records"].map(of)).toEqual([1, 15, 21, 47, 15]);
    expect(b.bake.derivedEvents).toBe(113);
    expect(b.events).toHaveLength(141);
    const reg = b.events.find((e) => b.derivedBy.get(e.id) === "vehicles")!;
    expect(reg).toMatchObject({ type: "vehicle_registration", actors: ["case-000:veh.van", "case-000:org.bakery"], tags: ["background"] });
  });

  it("reports a fleet too small for the traffic at the generator", () => {
    const rules = rulesCopy();
    rules.background.vehicles!.fleet = [{ count: 3, weight: 1 }];
    const r = bakeCase(loadRaw(toyRaw(), rules));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors[0]!.file).toMatch(/^generators\//);
      expect(r.errors[0]!.message).toMatch(/fleet \(3 vehicles\) is too small/);
    }
  });

  it("reports a plate pattern too small for the fleet", () => {
    const rules = rulesCopy();
    rules.background.vehicles!.platePattern = "TOY-00D";
    const r = bakeCase(loadRaw(toyRaw(), rules));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]!.message).toMatch(/Can't find a free plate for pattern "TOY-00D"/);
  });
});
