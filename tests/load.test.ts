import { describe, expect, it } from "vitest";
import { checkCase } from "../compiler/check-case";
import { buildCase, type LoadedCase, type RawCaseFiles } from "../engine/load/case-package";
import type { LoadError } from "../engine/load/errors";
import { stateHash } from "../engine/util/hash";
import { fileData, loadWorldRules, toyRaw, TOY_CASE_DIR, WORLD_RULES_PATH } from "./helpers";

const rules = loadWorldRules();

function load(raw: RawCaseFiles, campaign?: unknown): LoadedCase {
  const r = buildCase(raw, rules, campaign);
  if (!r.ok) throw new Error(r.errors.map((e) => `${e.file}: ${e.path}: ${e.message}`).join("\n"));
  return r.case;
}

function errorsOf(mutate: (raw: RawCaseFiles) => void, campaign?: unknown): LoadError[] {
  const raw = toyRaw();
  mutate(raw);
  const r = buildCase(raw, rules, campaign);
  expect(r.ok, "expected the mutated case to fail").toBe(false);
  return r.ok ? [] : r.errors;
}

/** Asserts some error matches the file, path and message pattern. */
function expectError(errors: LoadError[], file: string, path: string, message: RegExp) {
  const hit = errors.find((e) => e.file === file && e.path === path && message.test(e.message));
  expect(hit, `no error at ${file}: ${path} matching ${message}\ngot:\n${errors.map((e) => `${e.file}: ${e.path}: ${e.message}`).join("\n")}`).toBeDefined();
}

/** Plain-JSON snapshot of a loaded case, for hashing. */
function snapshot(c: LoadedCase) {
  return {
    ...c,
    entities: [...c.entities.entries()],
    characters: [...c.characters.entries()],
    facts: [...c.facts.entries()],
    actions: [...c.actions.entries()],
    origins: [...c.origins.entries()],
  };
}

describe("case-000 loads", () => {
  const c = load(toyRaw());

  it("indexes everything", () => {
    expect(c.manifest.id).toBe("case-000");
    expect(c.characters.size).toBe(3);
    expect(c.entities.size).toBe(13); // 10 entities + 3 characters
    expect(c.facts.size).toBe(6);
    expect(c.events).toHaveLength(8);
    expect(c.behaviorRules).toHaveLength(5);
    expect(c.schedule).toHaveLength(1);
    expect(c.actions.size).toBe(4);
  });

  it("sorts events by time and outcomes by priority (highest first)", () => {
    const times = c.events.map((e) => e.t);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(c.outcomes.map((o) => o.priority)).toEqual([30, 20, 10]);
  });

  it("merges knowledge/ files into characters", () => {
    const employee = c.characters.get("case-000:char.employee")!;
    expect(employee.knowledge.map((k) => k.factId)).toEqual(["case-000:fact.employee_took_van", "case-000:fact.van_at_river_lot"]);
    const owner = c.characters.get("case-000:char.owner")!;
    expect(owner.knowledge).toHaveLength(1); // inline only
  });

  it("applies overrides on top of world rules", () => {
    expect(c.worldRules.retention["cctv_budget_recorder"]).toBe(2880);
    expect(c.worldRules.retention["cctv"]).toBe(rules.retention["cctv"]);
    expect(rules.retention["cctv_budget_recorder"]).toBeUndefined(); // base rules untouched
  });

  it("fills schema defaults", () => {
    const interview = c.actions.get("case-000:act.interview")!;
    expect(interview.prerequisites).toEqual([]);
    expect(interview.effects).toEqual([]);
    expect(c.behaviorRules[0]!.once).toBe(true);
    expect(c.behaviorRules[0]!.delay).toBe(0);
  });

  it("is deterministic and independent of file order", () => {
    const a = stateHash(snapshot(load(toyRaw())));
    const reversed = toyRaw();
    reversed.files = [...reversed.files].reverse();
    expect(stateHash(snapshot(load(reversed)))).toBe(a);
  });

  it("accepts a campaign context with declared flags", () => {
    const withFlag = load(toyRaw(), { flags: { "campaign:flag.toy_employee_warned_before": true } });
    expect(withFlag.campaign.flags).toEqual({ "campaign:flag.toy_employee_warned_before": true });
  });
});

describe("integrity errors name the file and path", () => {
  const EVENTS = "truth/events.json";
  const RULES = "behaviors/rules.json";
  const ENTITIES = "world/entities.json";

  it("schema errors inside a collection item", () => {
    const errors = errorsOf((raw) => {
      fileData(raw, EVENTS).events[2].tags = [];
    });
    expectError(errors, EVENTS, "events[2].tags", /Tag every event/);
  });

  it("duplicate ids", () => {
    const errors = errorsOf((raw) => {
      const ents = fileData(raw, ENTITIES).entities;
      ents.push({ ...ents[0] });
    });
    expectError(errors, ENTITIES, "entities[10].id", /Duplicate id "case-000:loc.bakery"/);
  });

  it("ids defined with another namespace", () => {
    const errors = errorsOf((raw) => {
      fileData(raw, ENTITIES).entities.push({ id: "case-001:loc.elsewhere", kind: "location" });
    });
    expectError(errors, ENTITIES, "entities[10].id", /must use its namespace/);
  });

  it("references into another case", () => {
    const errors = errorsOf((raw) => {
      fileData(raw, EVENTS).events[0].actors.push("case-001:char.stranger");
    });
    expectError(errors, EVENTS, "events[0].actors[1]", /belongs to another case/);
  });

  it("campaign references other than declared flags", () => {
    const errors = errorsOf((raw) => {
      fileData(raw, EVENTS).events[0].actors.push("campaign:char.recurring");
      fileData(raw, RULES).rules[1].trigger = { campaignFlag: "campaign:flag.not_imported" };
    });
    expectError(errors, EVENTS, "events[0].actors[1]", /campaign data, which isn't loaded yet/);
    expectError(errors, RULES, "rules[1].trigger.campaignFlag", /not declared in manifest campaign.imports/);
  });

  it("unknown references (entities, facts, events, rules, schedule, counters)", () => {
    const errors = errorsOf((raw) => {
      fileData(raw, EVENTS).events[3].facts.push("case-000:fact.missing");
      fileData(raw, EVENTS).events[3].location = "case-000:loc.nowhere";
      const rs = fileData(raw, RULES).rules;
      rs[3].trigger.all[1].ruleFired.id = "case-000:rule.missing";
      rs[0].effects[0].counter = "case-000:ctr.undeclared";
      rs[4].effects[0].target = "case-000:sched.missing";
      rs[2].trigger.all[2].not.eventOccurred = "case-000:evt.missing";
    });
    expectError(errors, EVENTS, "events[3].facts[2]", /Unknown id "case-000:fact.missing"/);
    expectError(errors, EVENTS, "events[3].location", /Unknown entity "case-000:loc.nowhere"/);
    expectError(errors, RULES, "rules[3].trigger.all[1].ruleFired.id", /Unknown id/);
    expectError(errors, RULES, "rules[0].effects[0].counter", /expected a counter in manifest.json/);
    expectError(errors, RULES, "rules[4].effects[0].target", /Unknown id "case-000:sched.missing"/);
    expectError(errors, RULES, "rules[2].trigger.all[2].not.eventOccurred", /Unknown id/);
  });

  it("lies must point at false facts; events establish only true facts", () => {
    const errors = errorsOf((raw) => {
      fileData(raw, "knowledge/employee.json").knowledge[0].entries[0].disclosure.lieWith = "case-000:fact.van_at_river_lot";
      fileData(raw, EVENTS).events[3].facts.push("case-000:fact.employee_home_all_night");
    });
    expectError(errors, "knowledge/employee.json", "knowledge[0].entries[0].disclosure.lieWith", /must point to a false fact/);
    expectError(errors, EVENTS, "events[3].facts[2]", /Events establish only true facts/);
  });

  it("knowledge for unknown characters, and repeated facts", () => {
    const errors = errorsOf((raw) => {
      const k = fileData(raw, "knowledge/neighbor.json").knowledge[0];
      k.entries.push({ ...k.entries[0] });
      fileData(raw, "knowledge/employee.json").knowledge[0].character = "case-000:char.ghost";
    });
    expectError(errors, "knowledge/neighbor.json", "knowledge[0].entries[2].factId", /already has a knowledge entry/);
    expectError(errors, "knowledge/employee.json", "knowledge[0].character", /Unknown entity "case-000:char.ghost"/);
  });

  it("subsystems must be listed in the manifest", () => {
    const errors = errorsOf((raw) => {
      fileData(raw, "manifest.json").subsystems = ["interviews", "media", "field"];
    });
    expectError(errors, "actions/actions.json", "actions[2].subsystem", /"cctv" is not listed/);
    expectError(errors, "world/characters.json", "characters[0].consentAuthority[0].subsystem", /"cctv" is not listed/);
  });

  it("outcome priorities are unique", () => {
    const errors = errorsOf((raw) => {
      fileData(raw, "manifest.json").outcomes[2].priority = 30;
    });
    expectError(errors, "manifest.json", "outcomes[2].priority", /already used by "case-000:outcome.van_sold"/);
  });

  it("appended event ids are defined and must be unique", () => {
    const errors = errorsOf((raw) => {
      fileData(raw, RULES).rules[3].effects[0].events[0].id = "case-000:evt.case_reported";
    });
    expectError(errors, RULES, "rules[3].effects[0].events[0].id", /Duplicate id "case-000:evt.case_reported"/);
  });

  it("overrides need a reason and a real section", () => {
    const errors = errorsOf((raw) => {
      const o = fileData(raw, "overrides/retention.json").overrides;
      o[0].reason = "";
      o.push({ rule: "schemaVersion.x", value: 2, reason: "Because." });
    });
    expectError(errors, "overrides/retention.json", "overrides[0].reason", /in-world reason/);
    expectError(errors, "overrides/retention.json", "overrides[1].rule", /can't be overridden/);
  });

  it("override values are re-validated against world rules", () => {
    const errors = errorsOf((raw) => {
      fileData(raw, "overrides/retention.json").overrides[0].value = -5;
    });
    expectError(errors, "overrides/", "retention.cctv_budget_recorder", /World rules are invalid after overrides/);
  });

  it("files outside the package layout, or with keys their folder can't hold", () => {
    const errors = errorsOf((raw) => {
      raw.files = [
        ...raw.files,
        { path: "notes.json", data: {} },
        { path: "truth/extra.json", data: { actions: [] } },
      ];
    });
    expectError(errors, "notes.json", "", /Not part of the case package/);
    expectError(errors, "truth/extra.json", "actions", /may hold only: events, facts/);
  });

  it("deferred folders are skipped, not rejected", () => {
    const raw = toyRaw();
    raw.files = [...raw.files, { path: "text/debrief.json", data: { anything: true } }];
    expect(load(raw).skipped).toEqual(["text/debrief.json"]);
  });

  it("collects every error in one pass", () => {
    const errors = errorsOf((raw) => {
      fileData(raw, EVENTS).events[0].tags = [];
      fileData(raw, "manifest.json").outcomes[2].priority = 30;
      fileData(raw, RULES).rules[0].effects[0].counter = "case-000:ctr.undeclared";
    });
    expect(errors.length).toBeGreaterThanOrEqual(3);
  });
});

describe("case:check", () => {
  it("prints a summary for a valid case", () => {
    const report = checkCase(TOY_CASE_DIR, WORLD_RULES_PATH);
    expect(report.ok).toBe(true);
    expect(report.text).toMatch(/✓ cases\/case-000: case-000 "The Borrowed Van \(toy case\)" is valid/);
  });

  it("names file and path for each error in a broken case on disk", () => {
    const report = checkCase("tests/fixtures/invalid/case-999", WORLD_RULES_PATH);
    expect(report.ok).toBe(false);
    expectError(report.errors, "truth/events.json", "events[0].tags", /Tag every event/);
    expectError(report.errors, "truth/events.json", "events[1].actors[0]", /Unknown entity "case-999:char.ghost"/);
    expectError(report.errors, "manifest.json", "outcomes[0].trigger.visited", /Unknown entity "case-999:loc.nowhere"/);
    expect(report.text).toMatch(/✗ tests\/fixtures\/invalid\/case-999: 3 errors/);
  });

  it("reports unreadable world rules", () => {
    const report = checkCase(TOY_CASE_DIR, "rules/does-not-exist.json");
    expect(report.ok).toBe(false);
    expect(report.errors[0]!.message).toMatch(/Can't read file/);
  });
});
