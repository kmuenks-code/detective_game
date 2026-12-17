import type { z } from "zod";
import { ActionDef, StandardActionsFile, type TimeSpec } from "../model/action";
import { BehaviorRule, ScheduledChange } from "../model/behavior";
import { Character, KnowledgeSet } from "../model/character";
import { Entity } from "../model/entity";
import { WorldEvent } from "../model/event";
import { Fact } from "../model/fact";
import { Hint } from "../model/finding";
import { InterviewText, TopicDef } from "../model/interview";
import { DECISION_TIMES } from "../model/legal";
import { CaseManifest } from "../model/manifest";
import { buildFor } from "../model/person";
import type { PlatesConfig } from "../model/plates";
import { Addition, SettingCharacter } from "../model/addition";
import { minutesBetween } from "../model/calendar";
import { SettingManifest } from "../model/setting";
import { VOCABULARY_COLLECTIONS, VocabularyFile } from "../model/vocabulary";
import { SeriesDef } from "../model/series";
import { TravelEntry } from "../model/travel";
import { GeneratorConfig, generatorDef } from "../generators/registry";
import type { OutcomeDef } from "../model/outcome";
import { CampaignContext, emptyCampaignContext } from "../model/state";
import { RuleOverride, WorldRules } from "../model/world-rules";
import { applyAdditions } from "./additions";
import { formatPath, place, type DataPath, type LoadError, type Located } from "./errors";
import { checkIntegrity } from "./integrity";
import { INTERVIEW_RESOLVER, INTERVIEW_TIMES } from "../subsystems/interviews";
import { checkAssessment } from "./assessment-check";
import { checkInterviews } from "./interview-check";
import { checkVocabulary } from "./vocabulary-check";
import { collectRefs } from "../conditions/refs";
import { parseId } from "../model/ids";
import { PERSON_ATTR } from "../subsystems/core.vocab";
import { NO_DECLARATIONS, buildVocabulary, type CaseVocabulary, type DeclaredVocabulary, type LocatedVocabulary } from "../subsystems/case-vocabulary";
import { SUBSYSTEMS, SUBSYSTEM_RESOLVERS, querySpec } from "../subsystems/registry";
import { VEHICLE_ATTR } from "../subsystems/vehicles.vocab";
import { SOURCE_TYPE_REGISTRY } from "../subsystems/vocabulary";
import { applyOverrides } from "./overrides";
import { anchorFrom, resolveTimeNotation } from "./time-notation";

/**
 * Case package contract (DESIGN §11.1). Each data file is a JSON object whose keys are the
 * collections its folder may hold, each an array:
 *
 *   world/       { entities: [...], characters: [...], travel: [...], additions: [...] }
 *   truth/       { events: [...], series: [...], facts: [...] }
 *   knowledge/   { knowledge: [...], topics: [...] }   (one knowledge entry per character; the case's own questions)
 *   behaviors/   { rules: [...], schedule: [...] }
 *   actions/     { actions: [...] }
 *   overrides/   { overrides: [...] }
 *   generators/  { generators: [...] }
 *   text/        { interviews: [...], hints: [...] }   (one interview entry per character; hints for the debrief)
 *   vocabulary/  { eventTypes: [...], linkTypes: [...], attributes: [...], recordKinds: [...] }
 */

/** A raw JSON file. `path` is relative to the case root with forward slashes, e.g. `truth/events.json`. */
export interface RawFile {
  path: string;
  data: unknown;
}

export interface RawCaseFiles {
  manifest: RawFile;
  files: readonly RawFile[];
  /** The setting the manifest names, if any (read from `settings/<id>/`). */
  setting?: RawSettingFiles | undefined;
}

/**
 * A setting package. `files` paths are relative to the setting root; errors and origins show them
 * under `root` (e.g. `settings/toy_town/world/places.json`).
 */
export interface RawSettingFiles {
  root: string;
  manifest: RawFile;
  files: readonly RawFile[];
}

const COLLECTIONS = {
  entities: Entity,
  characters: Character,
  additions: Addition,
  events: WorldEvent,
  series: SeriesDef,
  facts: Fact,
  knowledge: KnowledgeSet,
  rules: BehaviorRule,
  schedule: ScheduledChange,
  actions: ActionDef,
  overrides: RuleOverride,
  travel: TravelEntry,
  generators: GeneratorConfig,
  topics: TopicDef,
  interviews: InterviewText,
  hints: Hint,
  ...VOCABULARY_COLLECTIONS,
} as const;
type CollectionName = keyof typeof COLLECTIONS;

const VOCABULARY_KEYS = ["eventTypes", "linkTypes", "attributes", "recordKinds"] as const satisfies readonly (keyof typeof VOCABULARY_COLLECTIONS)[];

const FOLDERS: Readonly<Record<string, readonly CollectionName[]>> = {
  world: ["entities", "characters", "travel", "additions"],
  truth: ["events", "series", "facts"],
  knowledge: ["knowledge", "topics"],
  behaviors: ["rules", "schedule"],
  actions: ["actions"],
  overrides: ["overrides"],
  generators: ["generators"],
  text: ["interviews", "hints"],
  vocabulary: VOCABULARY_KEYS,
};

/** What a setting package may hold: shared places, things and people, roads, world-rule overrides and names. */
const SETTING_FOLDERS: Readonly<Record<string, readonly CollectionName[]>> = {
  world: ["entities", "characters", "travel"],
  overrides: ["overrides"],
  vocabulary: VOCABULARY_KEYS,
};

export type ParsedCollections = {
  [K in CollectionName]: Located<z.output<(typeof COLLECTIONS)[K]>>[];
};

export interface ParsedCase {
  manifest: CaseManifest;
  /** The loaded setting, if the case names one. Files under `setting.root` hold its data. */
  setting?: { manifest: SettingManifest; root: string } | undefined;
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

/** Origin key for the i-th entry of `LoadedCase.travel` (entries have no id of their own). */
export const travelKey = (i: number) => `travel:${i}`;

/** Origin key for the i-th entry of `LoadedCase.hints`. */
export const hintKey = (i: number) => `hint:${i}`;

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
  /** The authored event log, sorted by time, then id. Series occurrences are added when baking. */
  events: readonly WorldEvent[];
  /** Event series (repeating ground truth), sorted by id. Expanded into events when baking. */
  series: readonly SeriesDef[];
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
  /** The setting the case takes place in, if any. Its entities, travel and overrides are merged in above. */
  setting?: SettingManifest | undefined;
  /** Plate states (from the setting, else the case). Authored vehicles without plateState already have `home`. */
  plates?: PlatesConfig | undefined;
  /** Every question the player can ask: the standard ones (world rules), then the case's own. */
  topics: readonly TopicDef[];
  /** How characters talk, by character id. */
  interviewText: ReadonlyMap<string, InterviewText>;
  /** What the debrief may say about this case, besides the shared hints in world rules. */
  hints: readonly Hint[];
  /** Problems that don't stop the case from loading (e.g. a subsystem the data needs isn't listed). */
  warnings: readonly LoadError[];
  /** Every name the case may use: the engine's, the shared ones, its setting's and its own. */
  vocabulary: CaseVocabulary;
  /** Registered names the case uses, by owning subsystem (see vocabulary-check.ts). */
  vocabularyUse: Readonly<Record<string, readonly string[]>>;
}

export type LoadResult = { ok: true; case: LoadedCase } | { ok: false; errors: LoadError[] };

function zodErrors(file: string, base: DataPath, error: z.ZodError): LoadError[] {
  return error.issues.map((i) => ({ file, path: formatPath([...base, ...i.path]), message: i.message }));
}

export function parseWorldRules(raw: RawFile): { rules?: WorldRules; errors: LoadError[] } {
  const r = WorldRules.safeParse(raw.data);
  return r.success ? { rules: r.data, errors: [] } : { errors: zodErrors(raw.path, [], r.error) };
}

/**
 * Parses the campaign's standard actions (`rules/actions.json`). They are shared by every case, so:
 * ids use the `campaign` namespace, times come from world rules (`{ "rule": key }`), they change
 * no counters (counters belong to cases) and their conditions name no case data.
 */
export function parseStandardActions(raw: RawFile): { actions?: ActionDef[]; errors: LoadError[] } {
  const r = StandardActionsFile.safeParse(raw.data);
  if (!r.success) return { errors: zodErrors(raw.path, [], r.error) };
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

const SHARED_VOCABULARY = "rules/vocabulary.json";

/** Parses the names every case shares (`rules/vocabulary.json`). */
export function parseSharedVocabulary(raw: RawFile): { vocabulary?: VocabularyFile; errors: LoadError[] } {
  const r = VocabularyFile.safeParse(raw.data);
  if (!r.success) return { errors: zodErrors(raw.path, [], r.error) };
  const { errors } = buildVocabulary(locate(r.data, raw.path));
  return errors.length ? { errors } : { vocabulary: r.data, errors };
}

const locate = (v: DeclaredVocabulary, file: string): LocatedVocabulary => {
  const at = <T>(key: string, list: readonly T[]) => list.map((value, i) => ({ value, file, path: [key, i] }));
  return { eventTypes: at("eventTypes", v.eventTypes), linkTypes: at("linkTypes", v.linkTypes), attributes: at("attributes", v.attributes), recordKinds: at("recordKinds", v.recordKinds) };
};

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
  sharedVocabulary: DeclaredVocabulary = NO_DECLARATIONS,
): LoadResult {
  const errors: LoadError[] = [];

  // Time notation ("D-1 23:30", "2h") becomes minutes before anything is parsed. A schema error on
  // a path the notation pass already reported is dropped, so each mistake is reported once.
  const rawManifest = raw.manifest.data as Record<string, unknown> | null;
  const anchor = typeof rawManifest === "object" && rawManifest !== null ? anchorFrom(rawManifest["t0Calendar"], rawManifest["t0DayNumber"]) : undefined;
  const notationErrors: LoadError[] = [];
  const resolveFile = (f: RawFile): RawFile => {
    const r = resolveTimeNotation(f.data, anchor, f.path);
    notationErrors.push(...r.errors);
    return { path: f.path, data: r.data };
  };
  const manifestFile = resolveFile(raw.manifest);
  const rawFiles = raw.files.map(resolveFile);
  // A setting has no T0 of its own, so only durations (travel minutes) can use notation there.
  const settingFiles = (raw.setting?.files ?? []).map((f) => {
    const shown = `${raw.setting!.root}/${f.path}`;
    const r = resolveTimeNotation(f.data, undefined, shown);
    notationErrors.push(...r.errors);
    return { path: f.path, data: r.data };
  });
  const reported = new Set(notationErrors.map((e) => `${e.file}|${e.path}`));
  const issuesToErrors = (file: string, base: DataPath, error: z.ZodError): LoadError[] =>
    zodErrors(file, base, error).filter((e) => !reported.has(`${e.file}|${e.path}`));
  errors.push(...notationErrors);

  const manifestResult = CaseManifest.safeParse(manifestFile.data);
  if (!manifestResult.success) errors.push(...issuesToErrors(raw.manifest.path, [], manifestResult.error));

  const campaignResult = CampaignContext.safeParse(campaignInput);
  if (!campaignResult.success) errors.push(...issuesToErrors("<campaign context>", [], campaignResult.error));

  const collections = Object.fromEntries(Object.keys(COLLECTIONS).map((k) => [k, []])) as unknown as ParsedCollections;

  const parseFiles = (list: readonly RawFile[], folders: Readonly<Record<string, readonly CollectionName[]>>, root: string | undefined) => {
    const files = [...list].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    for (const file of files) {
      const shown = root ? `${root}/${file.path}` : file.path;
      const folder = file.path.split("/")[0]!;
      const allowed = folders[folder];
      if (!allowed || !file.path.includes("/")) {
        errors.push({
          file: shown,
          path: "",
          message: `Not part of the ${root ? "setting" : "case"} package. Data files go in: ${Object.keys(folders).join(", ")}`,
        });
        continue;
      }
      const data = file.data;
      if (typeof data !== "object" || data === null || Array.isArray(data)) {
        errors.push({ file: shown, path: "", message: `Expected an object with keys: ${allowed.join(", ")}` });
        continue;
      }
      for (const [key, items] of Object.entries(data)) {
        if (!(allowed as readonly string[]).includes(key)) {
          errors.push({ file: shown, path: key, message: `"${folder}/" files${root ? " in a setting" : ""} may hold only: ${allowed.join(", ")}` });
          continue;
        }
        if (!Array.isArray(items)) {
          errors.push({ file: shown, path: key, message: "Expected an array" });
          continue;
        }
        const name = key as CollectionName;
        const schema: z.ZodType = root && name === "characters" ? SettingCharacter : COLLECTIONS[name];
        items.forEach((item: unknown, i: number) => {
          const r = schema.safeParse(item);
          if (r.success) {
            (collections[name] as Located<unknown>[]).push({ value: r.data, file: shown, path: [name, i] });
          } else {
            errors.push(...issuesToErrors(shown, [name, i], r.error));
          }
        });
      }
    }
  };

  // The setting first: its overrides apply before the case's, and its data is listed first.
  let setting: { manifest: SettingManifest; root: string } | undefined;
  const wanted = manifestResult.success ? manifestResult.data.setting : undefined;
  if (raw.setting) {
    const root = raw.setting.root;
    const sm = SettingManifest.safeParse(raw.setting.manifest.data);
    if (!sm.success) errors.push(...zodErrors(`${root}/${raw.setting.manifest.path}`, [], sm.error));
    else if (wanted !== sm.data.id) {
      errors.push({ file: `${root}/${raw.setting.manifest.path}`, path: "id", message: `This is setting "${sm.data.id}", but the case's manifest names ${wanted ? `"${wanted}"` : "no setting"}` });
    } else setting = { manifest: sm.data, root };
    parseFiles(settingFiles, SETTING_FOLDERS, root);
  } else if (wanted) {
    errors.push({ file: raw.manifest.path, path: "setting", message: `Setting "${wanted}" was not loaded (expected settings/${wanted}/setting.json)` });
  }
  parseFiles(rawFiles, FOLDERS, undefined);

  if (!manifestResult.success || !campaignResult.success) return { ok: false, errors };

  // Plate states come from the setting, or from the case when it has none. The town's residents
  // have the same plates in every case, so a case in a setting doesn't set its own.
  if (setting && manifestResult.data.plates) {
    errors.push({ file: raw.manifest.path, path: "plates", message: `A case in a setting doesn't set its own plates: they are the town's (settings/${setting.manifest.id}/setting.json)` });
  }
  const plates = setting ? setting.manifest.plates : manifestResult.data.plates;
  const firstVehicle = collections.entities.find((l) => l.value.kind === "vehicle") ?? collections.generators.find((l) => l.value.type === "vehicle_traffic");
  if (firstVehicle && !plates) {
    errors.push({
      file: firstVehicle.file,
      path: formatPath(firstVehicle.path),
      message: `The case has vehicles (or vehicle traffic), but no plate states: set "plates": { "home": "<state>" } in the ${raw.setting ? "setting" : "case"} manifest`,
    });
  }

  const parsed: ParsedCase = { manifest: manifestResult.data, setting, collections, campaign: campaignResult.data, standardActions };
  const shared = locate(sharedVocabulary, SHARED_VOCABULARY);
  const { vocabulary: names, errors: nameErrors } = buildVocabulary({
    eventTypes: [...shared.eventTypes, ...collections.eventTypes],
    linkTypes: [...shared.linkTypes, ...collections.linkTypes],
    attributes: [...shared.attributes, ...collections.attributes],
    recordKinds: [...shared.recordKinds, ...collections.recordKinds],
  });
  errors.push(...nameErrors);
  const root = setting?.root;
  errors.push(...applyAdditions(collections.additions, collections.entities, collections.characters, (file) => root !== undefined && file.startsWith(`${root}/`), names));
  const { t0Calendar } = manifestResult.data;
  if (setting?.manifest.asOf !== undefined && t0Calendar !== undefined && minutesBetween(t0Calendar, `${setting.manifest.asOf}T00:00`) > 0) {
    errors.push({ file: raw.manifest.path, path: "t0Calendar", message: `The case starts before ${setting.manifest.asOf}, the date its setting's ages and records count from (asOf in ${setting.root}/setting.json). Set asOf to the earliest date any case there needs` });
  }
  errors.push(...checkIntegrity(parsed, names, new Set(worldRules.interviews?.topics.map((t) => t.id as string))));
  const vocabulary = checkVocabulary(parsed, names);
  errors.push(...vocabulary.errors);
  const warnings = [...vocabulary.warnings];

  const { rules: effectiveRules, errors: overrideErrors } = applyOverrides(worldRules, collections.overrides, parsed.setting?.root);
  errors.push(...overrideErrors);

  if (overrideErrors.length === 0) {
    for (const { value: g, file, path } of collections.generators) {
      generatorDef(g.type).checkRules(g, effectiveRules, (p, message) => errors.push({ file, path: formatPath([...path, ...p]), message }));
    }
    errors.push(...checkRuleKeys(parsed, effectiveRules, names));
    errors.push(...checkAssessment(parsed, effectiveRules, names));
    const interviews = checkInterviews(parsed, effectiveRules.interviews);
    errors.push(...interviews.errors);
    warnings.push(...interviews.warnings);
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, case: { ...assemble(parsed, effectiveRules), warnings, vocabulary: names, vocabularyUse: vocabulary.use } };
}

/**
 * Checks that need the effective world rules or the subsystem registry:
 *  - world-rules keys that actions and sources name exist
 *  - an action's resolver and query belong to the action's subsystem
 *  - each listed subsystem's own entity and case-wide checks pass
 *  - records held at the start can be made, and authored descriptions agree with themselves
 *  - a retention override for a key other than a source type is named by some source (`attrs.retention`)
 */
function checkRuleKeys(parsed: ParsedCase, rules: WorldRules, vocabulary: CaseVocabulary): LoadError[] {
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
    for (const kind of a.authorization?.kinds ?? []) {
      const key = kind === "consent" ? DECISION_TIMES.organization : kind === "subpoena" || kind === "warrant" ? DECISION_TIMES[kind] : undefined;
      if (key !== undefined && rules.requestTimes[key] === undefined) {
        errors.push({ file, path: formatPath([...path, "authorization", "kinds"]), message: `World rules have no requestTimes.${key}, which "${kind}" needs` });
      }
    }
    const r = SUBSYSTEM_RESOLVERS[a.resolve];
    if (!r) errors.push({ file, path: formatPath([...path, "resolve"]), message: `No resolver "${a.resolve}" is registered` });
    else if (r.subsystem !== a.subsystem) {
      errors.push({ file, path: formatPath([...path, "resolve"]), message: `Resolver "${a.resolve}" belongs to subsystem "${r.subsystem}", not "${a.subsystem}"` });
    }
    if (a.resolve === INTERVIEW_RESOLVER && (a.target?.kinds as readonly string[] | undefined)?.includes("character")) {
      const bad = [a.onSite && "onSite", a.params.window && "params.window", a.params.query !== undefined && "params.query", a.authorization && "authorization", a.processingTime !== undefined && "processingTime"].filter((x) => typeof x === "string");
      if (bad.length) errors.push({ file, path: formatPath(path), message: `An interview is a conversation: the action can't have ${bad.join(", ")}` });
      for (const k of Object.values(INTERVIEW_TIMES)) {
        if (rules.actionTimes[k] === undefined) errors.push({ file, path: formatPath([...path, "resolve"]), message: `World rules have no actionTimes.${k}, which interviews need` });
      }
    }
    if (a.params.query !== undefined && !querySpec(a.subsystem, a.params.query)) {
      errors.push({ file, path: formatPath([...path, "params", "query"]), message: `Subsystem "${a.subsystem}" registers no query "${a.params.query}"` });
    }
  }
  const listed = parsed.manifest.subsystems.map((s) => SUBSYSTEMS[s]).filter((s) => s !== undefined);
  const located = [...parsed.collections.entities, ...parsed.collections.characters];
  const report = (l: Located<unknown>, part: DataPath, message: string) => {
    const { file, path } = place(l, part);
    errors.push({ file, path: formatPath(path), message });
  };
  for (const l of located) {
    for (const s of listed) s.checkEntity?.(l.value, rules, (p, message) => report(l, p, message), vocabulary);
  }
  const where = new Map(located.map((l) => [l.value.id as string, l]));
  for (const s of listed) {
    s.checkCase?.(
      located.map((l) => l.value),
      rules,
      (id, p, message) => {
        const l = where.get(id);
        if (l) report(l, p, message);
        else errors.push({ file: "manifest.json", path: formatPath(p), message });
      },
    );
  }
  parsed.manifest.weather.forEach((w, i) => {
    if (!Object.hasOwn(rules.search.weather, w.is)) errors.push({ file: "manifest.json", path: formatPath(["weather", i, "is"]), message: `World rules have no search.weather for "${w.is}" (known: ${Object.keys(rules.search.weather).join(", ")})` });
  });
  // Records held at the start: the event happened by T0, and a listed subsystem keeps a record of it.
  parsed.manifest.recordsAtStart.forEach((id, i) => {
    const e = parsed.collections.events.find((l) => l.value.id === id)?.value;
    const at = (message: string) => errors.push({ file: "manifest.json", path: formatPath(["recordsAtStart", i]), message });
    if (!e) at(`"${id}" must be an event in truth/ (not one a series or an effect makes)`);
    else if (e.t > 0) at(`"${id}" happens after T0, so the player can't hold its record when the case opens`);
    else if (!listed.some((s) => s.recordTypes?.includes(e.type))) at(`No subsystem listed in manifest.json keeps a record of "${e.type}" events`);
  });
  // A description's parts must agree: cameras show the build, and licenses show all three.
  for (const l of parsed.collections.characters) {
    const ch = l.value;
    const [height, weight, build] = [PERSON_ATTR.height, PERSON_ATTR.weight, PERSON_ATTR.build].map((k) => ch.attrs[k]);
    if (typeof weight !== "number") continue;
    const at = (message: string) => report(l, ["attrs", PERSON_ATTR.weight], message);
    if (typeof height !== "number") at("A weight needs a height (attrs.heightCm) to go with it");
    else if (build !== undefined && build !== buildFor(height, weight)) at(`${weight} kg at ${height} cm is a ${buildFor(height, weight)} build, not ${String(build)}`);
  }
  const namedRetention = new Set(parsed.collections.entities.map((l) => l.value.attrs["retention"]).filter((k): k is string => typeof k === "string"));
  for (const { value: o, file, path } of parsed.collections.overrides) {
    const segs = o.rule.split(".");
    if (segs[0] !== "retention" || segs.length !== 2) continue;
    const key = segs[1]!;
    if (!SOURCE_TYPE_REGISTRY.has(key) && !namedRetention.has(key)) {
      errors.push({
        file,
        path: formatPath([...path, "rule"]),
        message: `No source uses retention "${key}": name it on the source it applies to (attrs.retention), or override a source type's default (retention.<sourceType>)`,
      });
    }
  }
  for (const l of parsed.collections.entities) {
    const key = l.value.attrs["retention"];
    if (key === undefined) continue;
    if (typeof key !== "string") report(l, ["attrs", "retention"], "retention names a world-rules retention key (a string)");
    else if (rules.retention[key] === undefined) report(l, ["attrs", "retention"], `World rules (after overrides) have no retention.${key}`);
  }
  return errors;
}

function assemble(parsed: ParsedCase, worldRules: WorldRules): Omit<LoadedCase, "warnings" | "vocabularyUse" | "vocabulary"> {
  const c = parsed.collections;

  const knowledgeByChar = new Map<string, Character["knowledge"]>();
  for (const { value: k } of c.knowledge) {
    knowledgeByChar.set(k.character, [...(knowledgeByChar.get(k.character) ?? []), ...k.entries]);
  }

  const characters = new Map<string, Character>();
  for (const { value: ch } of c.characters) {
    characters.set(ch.id, { ...ch, knowledge: [...ch.knowledge, ...(knowledgeByChar.get(ch.id) ?? [])] });
  }

  // A vehicle's plate is from the home state unless it says otherwise.
  const plates = parsed.setting ? parsed.setting.manifest.plates : parsed.manifest.plates;
  const entities = new Map<string, Entity | Character>();
  for (const { value: e } of c.entities) {
    const fill = e.kind === "vehicle" && plates && e.attrs[VEHICLE_ATTR.plateState] === undefined;
    entities.set(e.id, fill ? { ...e, attrs: { ...e.attrs, [VEHICLE_ATTR.plateState]: plates.home } } : e);
  }
  for (const ch of characters.values()) entities.set(ch.id, ch);

  const events = c.events
    .map((l) => l.value)
    .sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const outcomes = [...parsed.manifest.outcomes].sort((a, b) => b.priority - a.priority);

  const origins = new Map<string, Origin>();
  const at = (file: string, path: DataPath): Origin => ({ file, path: formatPath(path) });
  for (const name of ["entities", "characters", "events", "series", "facts", "rules", "schedule", "actions", "generators", "topics"] as const) {
    for (const l of c[name]) origins.set(l.value.id, at(l.file, l.path));
  }
  for (const l of c.series) l.value.events.forEach((t, j) => origins.set(t.id, at(l.file, [...l.path, "events", j])));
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
  c.travel.forEach((l, i) => origins.set(travelKey(i), at(l.file, l.path)));
  c.hints.forEach((l, i) => origins.set(hintKey(i), at(l.file, l.path)));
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
    series: c.series.map((l) => l.value).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    generators: c.generators.map((l) => l.value).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    origins,
    campaign: parsed.campaign,
    setting: parsed.setting?.manifest,
    plates,
    topics: parsed.manifest.subsystems.includes("interviews" as never) ? [...(worldRules.interviews?.topics ?? []), ...c.topics.map((l) => l.value)] : [],
    interviewText: new Map(c.interviews.map((l) => [l.value.character as string, l.value])),
    hints: c.hints.map((l) => l.value),
  };
}
