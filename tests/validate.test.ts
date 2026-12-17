import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkCase } from "../compiler/check-case";
import { validateBaked, validateCase, type Finding } from "../compiler/validate";
import { validateRun } from "../compiler/validate/run";
import { buildCase, knowledgeKey, type RawCaseFiles } from "../engine/load/case-package";
import type { LoadError } from "../engine/load/errors";
import { makeRuntime } from "../engine/runtime/game";
import { bakeRaw, fileData, formatErrors, loadStandardActions, loadWorldRules, run, toyRaw, TOY_CASE_DIR, WAIT, WORLD_RULES_PATH } from "./helpers";

const EVENTS = "truth/events.json";
const CHARS = "world/characters.json";
const ENTITIES = "world/entities.json";
const GENS = "generators/traffic.json";
const TRAVEL = "world/travel.json";

const E = "case-000:char.employee";
const O = "case-000:char.owner";
const N = "case-000:char.neighbor";
/** Someone's phone: everyone in the toy case has one, named after them. */
const phone = (who: string) => who.replace(":char.", ":phone.");

/** Mutates the toy case, bakes it, and returns the validators' findings. */
function findingsOf(mutate: (raw: RawCaseFiles) => void): Finding[] {
  const raw = toyRaw();
  mutate(raw);
  return validateBaked(bakeRaw(raw));
}

function loadErrorsOf(mutate: (raw: RawCaseFiles) => void): LoadError[] {
  const raw = toyRaw();
  mutate(raw);
  const r = buildCase(raw, loadWorldRules(), undefined, loadStandardActions());
  expect(r.ok, "expected the mutated case to fail to load").toBe(false);
  return r.ok ? [] : r.errors;
}

function expectAt(list: readonly LoadError[], file: string, path: string, message: RegExp, severity?: Finding["severity"]) {
  const hit = list.find((e) => e.file === file && e.path === path && message.test(e.message) && (!severity || (e as Finding).severity === severity));
  expect(hit, `nothing at ${file}: ${path} matching ${message}\ngot:\n${formatErrors(list)}`).toBeDefined();
}

const addEvent = (raw: RawCaseFiles, e: Record<string, unknown>) => {
  const events = fileData(raw, EVENTS).events as unknown[];
  events.push({ tags: ["background"], ...e });
  return events.length - 1;
};

describe("the toy case validates cleanly", () => {
  it("with its own seed and others", () => {
    for (const seed of [undefined, "a", "b", "c"]) {
      const b = bakeRaw(toyRaw(), seed === undefined ? {} : { seed });
      expect(validateBaked(b)).toEqual([]);
    }
  });
});

describe("physical consistency", () => {
  it("flags being in two places at once", () => {
    const f = findingsOf((raw) => {
      addEvent(raw, { id: "case-000:evt.drink", t: -405, tEnd: -390, type: "meeting", actors: [E], location: "case-000:loc.bakery" });
    });
    expectAt(f, EVENTS, "events[5]", /char\.employee can't be at case-000:loc\.river_lot .* it is at case-000:loc\.bakery until T-0d 06:30 \(case-000:evt\.drink\)/);
  });

  it("flags moving faster than the travel table allows", () => {
    const f = findingsOf((raw) => {
      addEvent(raw, { id: "case-000:evt.drink", t: -405, tEnd: -400, type: "meeting", actors: [E], location: "case-000:loc.bakery" });
    });
    expectAt(f, EVENTS, "events[5]", /takes at least 10 min \(only 5 min between\)/);
  });

  it("uses the travel table: a shorter entry makes the same move legal", () => {
    const f = findingsOf((raw) => {
      addEvent(raw, { id: "case-000:evt.drink", t: -405, tEnd: -400, type: "meeting", actors: [E], location: "case-000:loc.bakery" });
      fileData(raw, TRAVEL).travel[1].minutes = 5; // bakery ↔ river lot
    });
    expect(f.filter((x) => x.check === "physical")).toEqual([]);
  });

  it("places both ends of a trip", () => {
    const f = findingsOf((raw) => {
      fileData(raw, EVENTS).events[6].t = -390; // leaves the river lot only 5 min after parking... fine
      fileData(raw, EVENTS).events[6].tEnd = -385; // but arrives home 5 min later: needs 12
    });
    expectAt(f, EVENTS, "events[6]", /char\.employee can't be at case-000:loc\.employee_home .* at least 12 min \(only 5 min between\)/);
  });

  it("checks initialLocation against the log at T0", () => {
    const f = findingsOf((raw) => {
      fileData(raw, CHARS).characters[0].initialLocation = "case-000:loc.river_lot"; // the owner files the report at the bakery at T0
    });
    expectAt(f, CHARS, "characters[0].initialLocation", /char\.owner can't be at case-000:loc\.river_lot at T0 \(initialLocation\)/, "error");
  });

  it("warns when a thing's initialLocation disagrees with where the log left it", () => {
    const f = findingsOf((raw) => {
      fileData(raw, ENTITIES).entities[6].initialLocation = "case-000:loc.impound_lot";
    });
    expectAt(f, ENTITIES, "entities[6].initialLocation", /nothing logged moves it/, "warning");
    expect(f.filter((x) => x.severity === "error")).toEqual([]);
  });

  it("doesn't place actors of remote events, or entities that have no position", () => {
    const f = findingsOf((raw) => {
      addEvent(raw, { id: "case-000:evt.call", t: -400, type: "call", actors: [E, O, phone(E), phone(O)], location: "case-000:loc.main_street" });
      addEvent(raw, { id: "case-000:evt.order", t: -400, type: "announcement", actors: ["case-000:org.bakery"], location: "case-000:loc.river_lot" });
    });
    expect(f).toEqual([]);
  });
});

describe("knowledge consistency", () => {
  it("needs a source for every known fact", () => {
    const f = findingsOf((raw) => {
      fileData(raw, EVENTS).events[0].facts = [];
      fileData(raw, "truth/physical.json").events = []; // the ledger says so too
    });
    expectAt(f, CHARS, "characters[0].knowledge[0].factId", /char\.owner knows "case-000:fact\.owner_behind_on_rent" but has no source/);
  });

  it("lets a fact travel through a conveys event", () => {
    const raw = toyRaw();
    addEvent(raw, { id: "case-000:evt.confession", t: -300, type: "call", actors: [E, O, phone(E), phone(O)], conveys: ["case-000:fact.employee_took_van"] });
    fileData(raw, CHARS).characters[0].knowledge.push({ factId: "case-000:fact.employee_took_van", belief: "true", disclosure: { default: "if_pressed" } });
    const b = bakeRaw(raw);
    expect(validateBaked(b)).toEqual([]);
    expect(b.knownFrom.get(knowledgeKey(O, "case-000:fact.employee_took_van"))).toBe(-300);
  });

  it("lets a liar spread a false fact", () => {
    const raw = toyRaw();
    addEvent(raw, { id: "case-000:evt.alibi", t: 60, type: "call", actors: [E, N, phone(E), phone(N)], conveys: ["case-000:fact.employee_home_all_night"] });
    fileData(raw, "knowledge/neighbor.json").knowledge[0].entries.push({
      factId: "case-000:fact.employee_home_all_night",
      belief: "true",
      disclosure: { default: "if_asked" },
    });
    expect(validateBaked(bakeRaw(raw))).toEqual([]);
  });

  it("a false fact with no conveys event has no source", () => {
    const f = findingsOf((raw) => {
      fileData(raw, "knowledge/neighbor.json").knowledge[0].entries.push({
        factId: "case-000:fact.employee_home_all_night",
        belief: "true",
        disclosure: { default: "if_asked" },
      });
    });
    expectAt(f, "knowledge/neighbor.json", "knowledge[0].entries[2].factId", /it's false, so it can only reach them through an event that conveys it/);
  });

  it("nobody can pass on what nobody knows yet", () => {
    const f = findingsOf((raw) => {
      addEvent(raw, { id: "case-000:evt.early_call", t: -500, type: "call", actors: [E, O, phone(E), phone(O)], conveys: ["case-000:fact.employee_took_van"] });
    });
    expectAt(f, EVENTS, "events[10].conveys[0]", /Nobody in this event knew "case-000:fact\.employee_took_van" by T-0d 08:20/);
  });
});

describe("in-world lies (knowledge.asserts)", () => {
  const coverStory = (raw: RawCaseFiles) => {
    // The owner makes up the employee's alibi and tells it to the neighbor.
    fileData(raw, CHARS).characters[0].knowledge.push({
      factId: "case-000:fact.employee_home_all_night",
      belief: "false",
      asserts: true,
      disclosure: { default: "never" },
    });
    addEvent(raw, { id: "case-000:evt.cover_story", t: 30, type: "call", actors: [O, N, phone(O), phone(N)], conveys: ["case-000:fact.employee_home_all_night"] });
    fileData(raw, "knowledge/neighbor.json").knowledge[0].entries.push({
      factId: "case-000:fact.employee_home_all_night",
      belief: "true",
      disclosure: { default: "if_asked" },
    });
  };

  it("needs no source, lets the character convey it, and isn't a lie to the player", () => {
    const f = findingsOf((raw) => {
      coverStory(raw);
      fileData(raw, "manifest.json").noise.deliberateLies = 1; // only the employee's lieWith counts
    });
    expect(f).toEqual([]);
  });

  it("must be a false fact the character knows is false", () => {
    const errs = loadErrorsOf((raw) => {
      fileData(raw, CHARS).characters[0].knowledge.push({ factId: "case-000:fact.van_at_river_lot", belief: "false", asserts: true, disclosure: { default: "never" } });
    });
    expectAt(errs, CHARS, "characters[0].knowledge[1].asserts", /in-world lie must be a false fact; "case-000:fact\.van_at_river_lot" is true/);
    const schema = loadErrorsOf((raw) => {
      fileData(raw, CHARS).characters[0].knowledge.push({ factId: "case-000:fact.employee_home_all_night", belief: "true", asserts: true, disclosure: { default: "never" } });
    });
    expectAt(schema, CHARS, "characters[0].knowledge[1].belief", /asserts means the character knows the fact is false/);
  });
});

describe("noise budget", () => {
  it("counts lies, witness inaccuracies and red herrings against the budget", () => {
    const f = findingsOf((raw) => {
      const noise = fileData(raw, "manifest.json").noise;
      noise.deliberateLies = 0;
      noise.witnessInaccuracies = 0;
      fileData(raw, CHARS).characters[2].caseRole = "red_herring";
    });
    expectAt(f, "manifest.json", "noise.deliberateLies", /1 deliberate lies .* budget is 0: case-000:char\.employee → case-000:fact\.employee_home_all_night/);
    expectAt(f, "manifest.json", "noise.witnessInaccuracies", /1 witness inaccuracies/);
    expectAt(f, "manifest.json", "noise.redHerrings", /1 red herrings .* budget is 0/);
  });

  it("falls back to world-rule defaults when the manifest is silent", () => {
    const f = findingsOf((raw) => {
      const noise = fileData(raw, "manifest.json").noise;
      delete noise.redHerrings; // world rules allow 1
      fileData(raw, CHARS).characters[2].caseRole = "red_herring";
    });
    expect(f).toEqual([]);
  });
});

describe("generated data", () => {
  it("plates are unique within their state across all vehicles", () => {
    const f = findingsOf((raw) => {
      fileData(raw, ENTITIES).entities.push({ id: "case-000:veh.twin", kind: "vehicle", attrs: { plate: "TOY-001" } });
    });
    expectAt(f, ENTITIES, "entities[22].attrs.plate", /Plate "TOY-001" \(OH\) is already used by case-000:veh\.van/);
  });

  it("the same plate may be issued in two states", () => {
    const f = findingsOf((raw) => {
      fileData(raw, ENTITIES).entities.push({ id: "case-000:veh.twin", kind: "vehicle", attrs: { plate: "TOY-001", plateState: "PA" } });
    });
    expect(f.filter((x) => /Plate "TOY-001"/.test(x.message))).toEqual([]);
  });
});

describe("load-time checks added in milestone 2", () => {
  it("vehicle_pass payloads: vehicle only, and listed in actors", () => {
    const errors = loadErrorsOf((raw) => {
      fileData(raw, EVENTS).events[3].payload.plate = "TOY-001";
      fileData(raw, EVENTS).events[4].type = "vehicle_pass";
      fileData(raw, EVENTS).events[4].payload = { vehicle: "case-000:veh.van" };
      fileData(raw, EVENTS).events[4].actors = [N];
    });
    expectAt(errors, EVENTS, "events[3].payload", /"vehicle_pass" payload: Unrecognized key: "plate"/);
    expectAt(errors, EVENTS, "events[4].payload.vehicle", /must also be listed in actors/);
  });

  it("movement events need a location and a valid from", () => {
    const errors = loadErrorsOf((raw) => {
      delete fileData(raw, EVENTS).events[6].location;
      fileData(raw, EVENTS).events[6].payload.from = "case-000:loc.nowhere";
    });
    expectAt(errors, EVENTS, "events[6].location", /"trip" events need a location/);
    expectAt(errors, EVENTS, "events[6].payload.from", /Unknown entity "case-000:loc\.nowhere"/);
  });

  it("conveys must name facts", () => {
    const errors = loadErrorsOf((raw) => {
      fileData(raw, EVENTS).events[4].conveys = ["case-000:fact.missing"];
    });
    expectAt(errors, EVENTS, "events[4].conveys[0]", /Unknown id "case-000:fact\.missing"/);
  });

  it("authored ids can't use the reserved gen. prefix", () => {
    const errors = loadErrorsOf((raw) => {
      fileData(raw, EVENTS).events[7].id = "case-000:evt.gen.report";
    });
    expectAt(errors, EVENTS, "events[7].id", /reserved for generated data/);
  });

  it("travel entries: real locations, each pair once", () => {
    const errors = loadErrorsOf((raw) => {
      const t = fileData(raw, TRAVEL).travel;
      t.push({ between: ["case-000:loc.main_street", "case-000:loc.bakery"], minutes: 3 });
      t.push({ between: ["case-000:loc.bakery", "case-000:loc.nowhere"], minutes: 3 });
      t.push({ between: ["case-000:loc.bakery", "case-000:loc.bakery"], minutes: 3 });
    });
    expectAt(errors, TRAVEL, "travel[9].between", /already given \(world\/travel\.json: travel\[0\]\)/);
    expectAt(errors, TRAVEL, "travel[10].between[1]", /Unknown entity "case-000:loc\.nowhere"/);
    expectAt(errors, TRAVEL, "travel[11].between", /two different locations/);
  });

  it("generator configs: references, subsystems, profiles", () => {
    const errors = loadErrorsOf((raw) => {
      const g = fileData(raw, GENS).generators;
      g[0].location = "case-000:loc.nowhere";
      g[1].profile = "autobahn";
      fileData(raw, "manifest.json").subsystems = ["interviews", "media", "field"];
    });
    expectAt(errors, GENS, "generators[0].location", /Unknown entity "case-000:loc\.nowhere"/);
    expectAt(errors, GENS, "generators[0].subsystem", /"cctv" is not listed/);
    expectAt(errors, GENS, "generators[1].profile", /Unknown traffic profile "autobahn"/); // all reported in one pass
  });

  it("unknown traffic profiles", () => {
    const errors = loadErrorsOf((raw) => {
      fileData(raw, GENS).generators[1].profile = "autobahn";
    });
    expectAt(errors, GENS, "generators[1].profile", /Unknown traffic profile "autobahn" \(world rules have: town_main_road, town_side_street\)/);
  });

  it("generators need t0Calendar", () => {
    const errors = loadErrorsOf((raw) => {
      delete fileData(raw, "manifest.json").t0Calendar;
    });
    expectAt(errors, "manifest.json", "t0Calendar", /Cases with generators need t0Calendar/);
  });

  it("unknown generator types", () => {
    const errors = loadErrorsOf((raw) => {
      fileData(raw, GENS).generators[0].type = "pedestrians";
    });
    expect(errors.some((e) => e.file === GENS && e.path.startsWith("generators[0]"))).toBe(true);
  });
});

describe("case:check", () => {
  it("bakes, validates other seeds and writes the baked log", () => {
    const out = mkdtempSync(join(tmpdir(), "case-check-"));
    try {
      const report = checkCase(TOY_CASE_DIR, WORLD_RULES_PATH, { seeds: 3, outDir: out });
      expect(report.ok, report.text).toBe(true);
      expect(report.text).toMatch(/events \(generated\)\s+\d+/);
      expect(report.text).toMatch(/case-000:gen\.main_street_traffic: \d+ events, 1\d\.\d\/h average/);
      expect(report.text).toMatch(/3 other seeds baked and validated/);
      expect(report.text).toMatch(/events \(derived\)\s+\d+/);
      const written = JSON.parse(readFileSync(report.written!, "utf8")) as { hash: string; events: unknown[] };
      expect(written.hash).toBe(report.baked!.bake.hash);
      expect(written.events).toHaveLength(report.baked!.events.length);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});

describe("case:check validates the baseline run", () => {
  it("finds problems in events the world appends by itself (a tow with no time to drive)", () => {
    const raw = toyRaw();
    delete fileData(raw, "behaviors/schedule.json").schedule[0].effects[0].events[0].duration;
    expect(validateBaked(bakeRaw(raw)).filter((f) => f.check === "physical")).toEqual([]); // invisible in the bake
    const f = validateCase(bakeRaw(raw)).filter((x) => x.check === "physical");
    expect(f[0]).toMatchObject({ file: "behaviors/schedule.json", path: "schedule[0].effects[0].events[0]" });
    expect(f[0]!.message).toMatch(/veh\.van can't be at case-000:loc\.impound_lot .* at least 20 min \(only 0 min between\)/);
  });

  it("counts knowledge that a scheduled change brings", () => {
    const raw = toyRaw();
    const events = fileData(raw, "behaviors/schedule.json").schedule[0].effects[0].events;
    events.push({ id: "case-000:evt.owner_told_of_tow", offset: 30, type: "call", actors: [O, phone(O), phone(N)], tags: ["background"], facts: ["case-000:fact.van_at_river_lot"] });
    raw.files = raw.files.filter((f) => !f.path.startsWith("text/")); // written for the owner's own knowledge
    fileData(raw, CHARS).characters[0].knowledge = [{ factId: "case-000:fact.van_at_river_lot", belief: "true", disclosure: { default: "volunteer" } }];
    const b = bakeRaw(raw);
    expect(validateCase(b).filter((x) => x.check === "knowledge")).toEqual([]);
    // Nor is it an error in a run that ends before the change comes: the owner just doesn't know yet.
    const rt = makeRuntime(b);
    expect(validateRun(b, run(rt, [WAIT(10)])).filter((x) => x.check === "knowledge")).toEqual([]);
    expect(validateBaked(b).filter((x) => x.check === "knowledge")).toEqual([]);
  });
});
