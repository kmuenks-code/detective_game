import { describe, expect, it } from "vitest";
import { ActionDef } from "../engine/model/action";
import { BehaviorRule, ScheduledChange } from "../engine/model/behavior";
import { Character } from "../engine/model/character";
import { Effect } from "../engine/model/effect";
import { Entity } from "../engine/model/entity";
import { WorldEvent } from "../engine/model/event";
import { EvidenceHidden, EvidenceView } from "../engine/model/evidence";
import { CounterDef, CaseManifest } from "../engine/model/manifest";
import { CaseSave, emptyCampaignContext, migrateSave } from "../engine/model/state";
import { RuleOverride } from "../engine/model/world-rules";
import { Rng } from "../engine/rng/rng";
import { fileData, loadStandardActions, toyRaw } from "./helpers";

const ok = (schema: { safeParse: (x: unknown) => { success: boolean; error?: unknown } }, x: unknown) => {
  const r = schema.safeParse(x);
  expect(r.success, JSON.stringify(r.error)).toBe(true);
};
const bad = (schema: { safeParse: (x: unknown) => { success: boolean } }, x: unknown) =>
  expect(schema.safeParse(x).success).toBe(false);

describe("schemas accept the toy case and reject malformed data", () => {
  const raw = toyRaw();
  const entities = fileData(raw, "world/entities.json").entities;
  const characters = fileData(raw, "world/characters.json").characters;
  const events = fileData(raw, "truth/events.json").events;
  const rules = fileData(raw, "behaviors/rules.json").rules;
  const actions = loadStandardActions();
  const manifest = fileData(raw, "manifest.json");

  it("Entity", () => {
    entities.forEach((e: unknown) => ok(Entity, e));
    bad(Entity, { ...entities[0], colour: "red" }); // unknown key
    bad(Entity, { ...entities[0], kind: "vehicle" }); // loc.* id with vehicle kind
    bad(Entity, { ...entities[0], kind: "character" }); // characters use the Character schema
    bad(Entity, { ...entities[0], kind: "spaceship" });
  });

  it("Character", () => {
    characters.forEach((c: unknown) => ok(Character, c));
    bad(Character, { ...characters[0], caseRole: "villain" });
    bad(Character, { ...characters[0], profile: { age: -1 } });
    bad(Character, { ...characters[0], secrets: [{ factId: "case-000:fact.x", relatedToCase: false, protectiveness: 2 }] });
  });

  it("WorldEvent", () => {
    events.forEach((e: unknown) => ok(WorldEvent, e));
    bad(WorldEvent, { ...events[0], tags: [] }); // every event is tagged
    bad(WorldEvent, { ...events[0], t: 10, tEnd: 5 });
    bad(WorldEvent, { ...events[0], t: 1.5 });
  });

  it("BehaviorRule and ScheduledChange", () => {
    rules.forEach((r: unknown) => ok(BehaviorRule, r));
    ok(ScheduledChange, fileData(raw, "behaviors/schedule.json").schedule[0]);
    bad(BehaviorRule, { ...rules[0], effects: [] });
    bad(BehaviorRule, { ...rules[0], trigger: { timeAfter: 0, timeBefore: 1 } });
    expect(BehaviorRule.parse({ ...rules[0], once: undefined }).once).toBe(true);
  });

  it("Effect", () => {
    ok(Effect, { type: "adjustCounter", counter: "case-000:ctr.a", delta: -1 });
    bad(Effect, { type: "adjustCounter", counter: "case-000:ctr.a", delta: 0 });
    bad(Effect, { type: "teleport", entity: "case-000:veh.a" });
    bad(Effect, { type: "relocateEntity", entity: "case-000:veh.a", to: "case-000:char.b" });
  });

  it("ActionDef", () => {
    actions.forEach((a: unknown) => ok(ActionDef, a));
    bad(ActionDef, { ...actions[0], timeCost: -5 });
    bad(ActionDef, { ...actions[0], target: { kinds: [] } });
    bad(ActionDef, { ...actions[0], authorization: { kinds: ["bribe"] } });
  });

  it("CaseManifest and CounterDef", () => {
    ok(CaseManifest, manifest);
    bad(CaseManifest, { ...manifest, id: "case-0" });
    bad(CaseManifest, { ...manifest, timeLimit: 0 });
    bad(CaseManifest, { ...manifest, outcomes: [] });
    bad(CaseManifest, { ...manifest, t0Calendar: "next tuesday" });
    ok(CaseManifest, { ...manifest, t0Calendar: "2026-12-14T08:00" });
    bad(CounterDef, { id: "case-000:ctr.a", initial: 5, max: 3 });
    bad(CounterDef, { id: "case-000:ctr.a", initial: 0, min: 2, max: 1 });
  });

  it("RuleOverride needs an in-world reason", () => {
    ok(RuleOverride, { rule: "retention.cctv", value: 10, reason: "Cheap recorder." });
    bad(RuleOverride, { rule: "retention.cctv", value: 10, reason: "   " });
    bad(RuleOverride, { rule: "retention.cctv", value: 10 });
    bad(RuleOverride, { rule: "retention", value: 10, reason: "x" }); // must be a dot path
  });
});

describe("evidence is split into a UI-safe view and hidden provenance", () => {
  const view = {
    id: "case-000:ev.main_st_footage",
    category: "cctv",
    subtype: "vehicle_observation",
    source: "case-000:src.main_st_camera",
    eventTime: -409,
    acquiredAt: 130,
    locations: ["case-000:loc.main_street"],
    data: { plate: "TOY-0??", color: "white" },
    reliability: 0.8,
    legalBasis: "consent",
  };

  it("EvidenceView has no hidden fields", () => {
    ok(EvidenceView, view);
    bad(EvidenceView, { ...view, relevance: "direct" });
    bad(EvidenceView, { ...view, derivedFrom: ["case-000:evt.van_pass_main_st"] });
    bad(EvidenceView, { ...view, reliability: 1.2 });
    bad(EvidenceView, { ...view, legalBasis: "bribe" });
  });

  it("EvidenceHidden must derive from at least one event", () => {
    ok(EvidenceHidden, { evidenceId: view.id, derivedFrom: ["case-000:evt.van_pass_main_st"], relevance: "direct" });
    bad(EvidenceHidden, { evidenceId: view.id, derivedFrom: [], relevance: "direct" });
  });
});

describe("CaseSave", () => {
  it("round-trips through JSON", () => {
    const rng = new Rng("save-test");
    rng.next();
    const save = {
      schemaVersion: 1,
      caseId: "case-000",
      seed: "save-test",
      rng: rng.getState(),
      world: {
        counters: { "case-000:ctr.alert": 1 },
        firedRules: [{ id: "case-000:rule.employee_alarmed_by_interview", at: 45 }],
        ruleState: { "case-000:rule.employee_alarmed_by_interview": { count: 1, armed: false } },
        pendingEffects: [],
        scheduleDone: {},
        appendedEvents: [],
        entityLocations: { "case-000:veh.van": "case-000:loc.river_lot" },
        scheduleShifts: {},
        evidenceProvenance: {},
      },
      player: {
        clock: 45,
        evidence: {},
        knownEntities: ["case-000:veh.van"],
        knownLocations: {},
        visited: [],
        pendingRequests: [],
        inbox: [],
        log: [{ seq: 0, actionId: "campaign:act.interview", target: "case-000:char.employee", startedAt: 15, at: 45, result: "ok" }],
      },
      campaign: emptyCampaignContext(),
    };
    // A version-1 save (before milestone 6) is upgraded: no bake hash, an empty timeline.
    bad(CaseSave, save);
    const parsed = CaseSave.parse(migrateSave(JSON.parse(JSON.stringify(save))));
    expect(parsed).toMatchObject({ schemaVersion: 7, caseHash: null });
    expect(parsed.player.timeline).toEqual([]);
    expect(parsed.player.log[0]!.citations).toEqual([]); // defaults filled
    expect(Rng.fromState(parsed.rng).next()).toBe(Rng.fromState(rng.getState()).next());
    ok(CaseSave, migrateSave({ ...save, schemaVersion: 2, caseHash: "abc" }));
    // A version-2 save (before milestone 8a): requests under way were already allowed.
    const waiting = { seq: 0, actionId: "campaign:act.request_footage", requestedAt: 10, readyAt: 130 };
    const v3 = CaseSave.parse(migrateSave({ ...save, schemaVersion: 2, caseHash: "abc", player: { ...save.player, pendingRequests: [waiting] } }));
    expect(v3.player.pendingRequests).toMatchObject([{ stage: "records" }]);
    expect(v3.player.consents).toEqual([]);
    // A version-3 save (before milestone 8e): the inbox held only requests that came back.
    const back = { seq: 0, actionId: "campaign:act.request_footage", at: 130, evidence: [], notes: [] };
    const v4 = CaseSave.parse(migrateSave({ ...save, schemaVersion: 3, caseHash: "abc", player: { ...save.player, inbox: [back] } }));
    expect(v4.player.inbox).toMatchObject([{ kind: "request", seq: 0 }]);
    // A version-4 save (before milestone 8f): nobody found, nothing held, nobody arrested.
    const v5 = CaseSave.parse(migrateSave({ ...save, schemaVersion: 4, caseHash: "abc", player: { ...save.player, inbox: [{ ...back, kind: "request" }] } }));
    expect(v5.player).toMatchObject({ authorities: [], found: [], held: [], custody: [] });
    // A version-5 save (before milestone 9): records had a stage nothing set; no board or notebook.
    const item = { id: "case-000:ev.r1", category: "cctv", subtype: "vehicle", source: "case-000:src.cam", acquiredAt: 40, characters: [], locations: [], data: {}, reliability: 0.9 };
    const v6 = CaseSave.parse(migrateSave({ ...save, schemaVersion: 5, caseHash: "abc", player: { ...save.player, evidence: { "case-000:ev.r1": { item, stage: "raw", notes: "", tags: [] } } } }));
    expect(v6.player.evidence["case-000:ev.r1" as never]).toEqual({ item, flagged: false, notes: "", tags: [] });
    expect(v6.player).toMatchObject({ board: { nodes: [], edges: [] }, notebook: [] });
    // A version-6 save (before milestone 10): who was found had no time, endings had a label, and there were no findings.
    const v7 = CaseSave.parse(migrateSave({ ...save, schemaVersion: 6, caseHash: "abc", player: { ...save.player, found: ["case-000:char.a"], ended: { at: 20, outcome: "case-000:outcome.a", label: "It gives the ending away" } } }));
    expect(v7.player).toMatchObject({ found: [{ who: "case-000:char.a" }], ended: { at: 20, outcome: "case-000:outcome.a", by: "event" }, findings: [] });
    expect(JSON.stringify(v7)).not.toMatch(/gives the ending away/);
    expect(v7.player.filedAt).toBeUndefined();
    bad(CaseSave, migrateSave({ ...save, schemaVersion: 8, caseHash: "abc" }));
    expect(migrateSave("not a save")).toBe("not a save");
  });
});
