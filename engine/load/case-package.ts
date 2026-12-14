import type { z } from "zod";
import { ActionDef, StandardActionsFile, type TimeSpec } from "../model/action";
import { BehaviorRule, ScheduledChange } from "../model/behavior";
import { Character, KnowledgeSet } from "../model/character";
import { Entity } from "../model/entity";
import { WorldEvent } from "../model/event";
import { Fact } from "../model/fact";
import { CaseManifest } from "../model/manifest";
import { TravelEntry } from "../model/travel";
import { GeneratorConfig, generatorDef } from "../generators/registry";
import type { OutcomeDef } from "../model/outcome";
import { CampaignContext, emptyCampaignContext } from "../model/state";
import { RuleOverride, WorldRules } from "../model/world-rules";
import { formatPath, type DataPath, type LoadError, type Located } from "./errors";
import { checkIntegrity } from "./integrity";
import { collectRefs } from "../conditions/refs";
import { parseId } from "../model/ids";
import { isResolverKey } from "../runtime/resolvers";
import { applyOverrides } from "./overrides";

/**
 * Case package contract (DESIGN §11.1). Each data file is a JSON object whose keys are the
 * collections its folder may hold, each an array:
 *
 *   world/       { entities: [...], characters: [...], travel: [...] }
 *   truth/       { events: [...], facts: [...] }
 *   knowledge/   { knowledge: [...] }        (one entry per character)
 *   behaviors/   { rules: [...], schedule: [...] }
 *   actions/     { actions: [...] }
 *   overrides/   { overrides: [...] }
 *   generators/  { generators: [...] }
 *
 * `text/` is part of the package but is loaded from milestone 7 on.
 */

/** A raw JSON file. `path` is relative to the case root with forward slashes, e.g. `truth/events.json`. */
export interface RawFile {
  path: string;
  data: unknown;
}

export interface RawCaseFiles {
  manifest: RawFile;
  files: readonly RawFile[];
}

const COLLECTIONS = {
  entities: Entity,
  characters: Character,
  events: WorldEvent,
  facts: Fact,
  knowledge: KnowledgeSet,
  rules: BehaviorRule,
  schedule: ScheduledChange,
  actions: ActionDef,
  overrides: RuleOverride,
  travel: TravelEntry,
  generators: GeneratorConfig,
} as const;
type CollectionName = keyof typeof COLLECTIONS;

const FOLDERS: Readonly<Record<string, readonly CollectionName[]>> = {
  world: ["entities", "characters", "travel"],
  truth: ["events", "facts"],
  knowledge: ["knowledge"],
  behaviors: ["rules", "schedule"],
  actions: ["actions"],
  overrides: ["overrides"],
  generators: ["generators"],
};

/** Package folders whose contents later milestones load. Present files are listed as skipped. */
const DEFERRED_FOLDERS = new Set(["text"]);

export type ParsedCollections = {
  [K in CollectionName]: Located<z.output<(typeof COLLECTIONS)[K]>>[];
};

export interface ParsedCase {
  manifest: CaseManifest;
  collections: ParsedCollections;
  campaign: CampaignContext;
  /** Campaign-level standard actions (`rules/actions.json`), all of them. */
  standardActions: readonly ActionDef[];
}

/** Where a piece of data was authored, for error messages. */
export interface Origin {
  file: string;
  path: string;
}

/** Origin key for a knowledge entry (they have no id of their own). */
export const knowledgeKey = (character: string, fact: string) => `knowledge:${character}#${fact}`;

/** A fully loaded, validated case. Hidden data: engine-only, never handed to the UI. */
export interface LoadedCase {
  manifest: CaseManifest;
  /** Effective world rules: campaign defaults with this case's overrides applied. */
  worldRules: WorldRules;
  overrides: readonly RuleOverride[];
  /** All entities by id, characters included (knowledge merged in). */
  entities: ReadonlyMap<string, Entity | Character>;
  characters: ReadonlyMap<string, Character>;
  facts: ReadonlyMap<string, Fact>;
  /** The authored (baked) event log, sorted by time, then id. */
  events: readonly WorldEvent[];
  behaviorRules: readonly BehaviorRule[];
  schedule: readonly ScheduledChange[];
  /** The case's own actions plus the standard actions of the subsystems it uses. */
  actions: ReadonlyMap<string, ActionDef>;
  /** Highest priority first. */
  outcomes: readonly OutcomeDef[];
  /** Minimum travel minutes between locations (pairs not listed use world rules travel.defaultMinutes). */
  travel: readonly TravelEntry[];
  /** Background generator configs, sorted by id. They run when the case is baked (engine/bake). */
  generators: readonly GeneratorConfig[];
  /** Where each id (and each knowledge entry, see `knowledgeKey`) was authored. */
  origins: ReadonlyMap<string, Origin>;
  campaign: CampaignContext;
  /** Files present in folders that this milestone doesn't load yet. */
  skipped: readonly string[];
}

export type LoadResult = { ok: true; case: LoadedCase } | { ok: false; errors: LoadError[] };

function issuesToErrors(file: string, base: DataPath, error: z.ZodError): LoadError[] {
  return error.issues.map((i) => ({ file, path: formatPath([...base, ...i.path]), message: i.message }));
}

export function parseWorldRules(raw: RawFile): { rules?: WorldRules; errors: LoadError[] } {
  const r = WorldRules.safeParse(raw.data);
  return r.success ? { rules: r.data, errors: [] } : { errors: issuesToErrors(raw.path, [], r.error) };
}

/**
 * Parses the campaign's standard actions (`rules/actions.json`). They are shared by every case, so:
 * ids use the `campaign` namespace, times come from world rules (`{ "rule": key }`), they change
 * no counters (counters belong to cases) and their conditions name no case data.
 */
export function parseStandardActions(raw: RawFile): { actions?: ActionDef[]; errors: LoadError[] } {
  const r = StandardActionsFile.safeParse(raw.data);
  if (!r.success) return { errors: issuesToErrors(raw.path, [], r.error) };
  const errors: LoadError[] = [];
  const err = (path: DataPath, message: string) => errors.push({ file: raw.path, path: formatPath(path), message });
  const seen = new Set<string>();
  r.data.actions.forEach((a, i) => {
    const base = ["actions", i];
    if (parseId(a.id)?.namespace !== "campaign") err([...base, "id"], `Standard actions use the campaign namespace ("campaign:act.…")`);
    if (seen.has(a.id)) err([...base, "id"], `Duplicate id "${a.id}"`);
    seen.add(a.id);
    if (typeof a.timeCost === "number") err([...base, "timeCost"], `Standard actions take their time from world rules: use { "rule": "<actionTimes key>" }`);
    if (typeof a.processingTime === "number") err([...base, "processingTime"], `Standard actions take their time from world rules: use { "rule": "<requestTimes key>" }`);
    if (a.effects.length > 0) err([...base, "effects"], "Standard actions can't change counters (counters belong to cases): use a behavior rule in the case");
    const conds = [
      ...a.prerequisites.map((c, j) => [c, ["prerequisites", j]] as const),
      ...a.availability.map((c, j) => [c, ["availability", j]] as const),
      ...(a.authorization?.justification ?? []).map((c, j) => [c, ["authorization", "justification", j]] as const),
    ];
    for (const [c, p] of conds) {
      for (const ref of collectRefs(c, [...base, ...p])) {
        if (ref.role === "id" && parseId(ref.id)?.namespace !== "campaign") err(ref.path, `Standard actions can't refer to case data ("${ref.id}")`);
      }
    }
  });
  return errors.length ? { errors } : { actions: r.data.actions, errors };
}

/** Minutes for an action's time spec: literal, or a key into a world-rules section. */
export function resolveTimeSpec(spec: TimeSpec, section: Readonly<Record<string, number>>): number | undefined {
  return typeof spec === "number" ? spec : section[spec.rule];
}

/**
 * Parses and validates a case package. Pure: takes already-read JSON, does no I/O.
 * All errors are collected and returned together.
 */
export function buildCase(
  raw: RawCaseFiles,
  worldRules: WorldRules,
  campaignInput: unknown = emptyCampaignContext(),
  standardActions: readonly ActionDef[] = [],
): LoadResult {
  const errors: LoadError[] = [];

  const manifestResult = CaseManifest.safeParse(raw.manifest.data);
  if (!manifestResult.success) errors.push(...issuesToErrors(raw.manifest.path, [], manifestResult.error));

  const campaignResult = CampaignContext.safeParse(campaignInput);
  if (!campaignResult.success) errors.push(...issuesToErrors("<campaign context>", [], campaignResult.error));

  const collections = Object.fromEntries(Object.keys(COLLECTIONS).map((k) => [k, []])) as unknown as ParsedCollections;
  const skipped: string[] = [];

  const files = [...raw.files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const file of files) {
    const folder = file.path.split("/")[0]!;
    if (DEFERRED_FOLDERS.has(folder)) {
      skipped.push(file.path);
      continue;
    }
    const allowed = FOLDERS[folder];
    if (!allowed || !file.path.includes("/")) {
      errors.push({
        file: file.path,
        path: "",
        message: `Not part of the case package. Data files go in: ${[...Object.keys(FOLDERS), ...DEFERRED_FOLDERS].join(", ")}`,
      });
      continue;
    }
    const data = file.data;
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      errors.push({ file: file.path, path: "", message: `Expected an object with keys: ${allowed.join(", ")}` });
      continue;
    }
    for (const [key, items] of Object.entries(data)) {
      if (!(allowed as readonly string[]).includes(key)) {
        errors.push({ file: file.path, path: key, message: `"${folder}/" files may hold only: ${allowed.join(", ")}` });
        continue;
      }
      if (!Array.isArray(items)) {
        errors.push({ file: file.path, path: key, message: "Expected an array" });
        continue;
      }
      const name = key as CollectionName;
      const schema = COLLECTIONS[name];
      items.forEach((item: unknown, i: number) => {
        const r = schema.safeParse(item);
        if (r.success) {
          (collections[name] as Located<unknown>[]).push({ value: r.data, file: file.path, path: [name, i] });
        } else {
          errors.push(...issuesToErrors(file.path, [name, i], r.error));
        }
      });
    }
  }

  if (!manifestResult.success || !campaignResult.success) return { ok: false, errors };

  const parsed: ParsedCase = { manifest: manifestResult.data, collections, campaign: campaignResult.data, standardActions };
  errors.push(...checkIntegrity(parsed));

  const { rules: effectiveRules, errors: overrideErrors } = applyOverrides(worldRules, collections.overrides);
  errors.push(...overrideErrors);

  if (overrideErrors.length === 0) {
    for (const { value: g, file, path } of collections.generators) {
      generatorDef(g.type).checkRules(g, effectiveRules, (p, message) => errors.push({ file, path: formatPath([...path, ...p]), message }));
    }
    errors.push(...checkRuleKeys(parsed, effectiveRules));
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, case: assemble(parsed, effectiveRules, skipped) };
}

/** World-rules keys that actions and sources name must exist in the effective rules; resolver keys must be registered. */
function checkRuleKeys(parsed: ParsedCase, rules: WorldRules): LoadError[] {
  const errors: LoadError[] = [];
  const actions: Located<ActionDef>[] = [
    ...parsed.collections.actions,
    ...parsed.standardActions.map((a, i) => ({ value: a, file: "rules/actions.json", path: ["actions", i] })),
  ];
  for (const { value: a, file, path } of actions) {
    if (typeof a.timeCost !== "number" && rules.actionTimes[a.timeCost.rule] === undefined) {
      errors.push({ file, path: formatPath([...path, "timeCost", "rule"]), message: `World rules have no actionTimes.${a.timeCost.rule}` });
    }
    if (a.processingTime !== undefined && typeof a.processingTime !== "number" && rules.requestTimes[a.processingTime.rule] === undefined) {
      errors.push({ file, path: formatPath([...path, "processingTime", "rule"]), message: `World rules have no requestTimes.${a.processingTime.rule}` });
    }
    if (!isResolverKey(a.resolve)) errors.push({ file, path: formatPath([...path, "resolve"]), message: `No resolver "${a.resolve}" is registered` });
  }
  for (const { value: e, file, path } of parsed.collections.entities) {
    const key = e.attrs["retention"];
    if (key === undefined) continue;
    if (typeof key !== "string") errors.push({ file, path: formatPath([...path, "attrs", "retention"]), message: "retention names a world-rules retention key (a string)" });
    else if (rules.retention[key] === undefined) {
      errors.push({ file, path: formatPath([...path, "attrs", "retention"]), message: `World rules (after overrides) have no retention.${key}` });
    }
  }
  return errors;
}

function assemble(parsed: ParsedCase, worldRules: WorldRules, skipped: string[]): LoadedCase {
  const c = parsed.collections;

  const knowledgeByChar = new Map<string, Character["knowledge"]>();
  for (const { value: k } of c.knowledge) {
    knowledgeByChar.set(k.character, [...(knowledgeByChar.get(k.character) ?? []), ...k.entries]);
  }

  const characters = new Map<string, Character>();
  for (const { value: ch } of c.characters) {
    characters.set(ch.id, { ...ch, knowledge: [...ch.knowledge, ...(knowledgeByChar.get(ch.id) ?? [])] });
  }

  const entities = new Map<string, Entity | Character>();
  for (const { value: e } of c.entities) entities.set(e.id, e);
  for (const ch of characters.values()) entities.set(ch.id, ch);

  const events = c.events
    .map((l) => l.value)
    .sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const outcomes = [...parsed.manifest.outcomes].sort((a, b) => b.priority - a.priority);

  const origins = new Map<string, Origin>();
  const at = (file: string, path: DataPath): Origin => ({ file, path: formatPath(path) });
  for (const name of ["entities", "characters", "events", "facts", "rules", "schedule", "actions", "generators"] as const) {
    for (const l of c[name]) origins.set(l.value.id, at(l.file, l.path));
  }
  for (const l of [...c.rules, ...c.schedule]) {
    l.value.effects.forEach((e, i) => {
      if (e.type === "appendEvents") e.events.forEach((t, j) => origins.set(t.id, at(l.file, [...l.path, "effects", i, "events", j])));
    });
  }
  for (const l of c.characters) {
    l.value.knowledge.forEach((k, i) => origins.set(knowledgeKey(l.value.id, k.factId), at(l.file, [...l.path, "knowledge", i])));
  }
  for (const l of c.knowledge) {
    l.value.entries.forEach((k, i) => origins.set(knowledgeKey(l.value.character, k.factId), at(l.file, [...l.path, "entries", i])));
  }
  parsed.standardActions.forEach((a, i) => origins.set(a.id, at("rules/actions.json", ["actions", i])));
  parsed.manifest.counters.forEach((ctr, i) => origins.set(ctr.id, at("manifest.json", ["counters", i])));
  parsed.manifest.outcomes.forEach((o, i) => origins.set(o.id, at("manifest.json", ["outcomes", i])));

  return {
    manifest: parsed.manifest,
    worldRules,
    overrides: c.overrides.map((l) => l.value),
    entities,
    characters,
    facts: new Map(c.facts.map((l) => [l.value.id, l.value])),
    events,
    behaviorRules: c.rules.map((l) => l.value),
    schedule: c.schedule.map((l) => l.value),
    actions: new Map([
      ...parsed.standardActions.filter((a) => parsed.manifest.subsystems.includes(a.subsystem)).map((a) => [a.id, a] as const),
      ...c.actions.map((l) => [l.value.id, l.value] as const),
    ]),
    outcomes,
    travel: c.travel.map((l) => l.value),
    generators: c.generators.map((l) => l.value).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    origins,
    campaign: parsed.campaign,
    skipped,
  };
}
