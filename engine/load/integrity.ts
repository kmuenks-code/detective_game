import { collectRefs, matchRefs, pathsOf } from "../conditions/refs";
import { REPORT_OPERATORS, type Condition } from "../model/condition";
import type { Effect } from "../model/effect";
import type { ConsentAuthority } from "../model/entity";
import type { EventTemplate, WorldEvent } from "../model/event";
import { isEntityIdKind, isGeneratedId, parseId, type IdKind } from "../model/ids";
import type { AlwaysOrWhen, TopicMatch } from "../model/interview";
import { travelPairKey } from "../model/travel";
import { generatorDef } from "../generators/registry";
import { isInstanceOf, isRepeatInstanceOf } from "../model/repeat-ids";
import { slotRefs, substituteSlots } from "../model/series";
import { SOURCE_TYPE_REGISTRY } from "../subsystems/vocabulary";
import type { CaseVocabulary } from "../subsystems/case-vocabulary";
import type { ParsedCase } from "./case-package";
import { formatPath, place, type DataPath, type LoadError, type Located } from "./errors";
import { wordingConditions } from "./interview-check";
import { characterNames, saidProblems } from "./names";

const MANIFEST = "manifest.json";

/**
 * Cross-reference checks that a single schema can't do:
 *  - ids are unique and use the case's own namespace
 *  - every reference resolves (entities, facts, events, rules, schedule, actions, counters, flags)
 *  - references into another case are rejected; campaign references must be declared imports
 *  - lies point at false facts; events establish only true facts
 *  - subsystems used by actions / consent / evidence matches are listed in the manifest
 *  - only endings and hints ask how the report turned out (`established`, `reported`)
 *  - outcome priorities are unique; a character's knowledge doesn't repeat a fact
 *  - authored ids don't use the reserved `gen.` slug prefix
 *  - event payloads match their registered type (see engine/subsystems/*.vocab.ts; names are
 *    checked in vocabulary-check.ts)
 *  - travel entries name locations, once per pair; generator configs reference real data
 *  - standard actions (`campaign:act.*`) exist and belong to a listed subsystem; cases don't redefine them
 *  - relocations move entities that have a location, and log an `entity_relocated` event
 *  - authored ids don't collide with the ids repeatable rules generate (`<template>.n<k>`)
 *  - a setting's data defines only `campaign:` ids and refers to nothing case-scoped; a case may
 *    refer to the `campaign:` entities its setting defines, and add to them (additions.ts)
 */
export function checkIntegrity(parsed: ParsedCase, vocabulary: CaseVocabulary, standardTopics: ReadonlySet<string> = new Set()): LoadError[] {
  const { manifest, collections: c, campaign, standardActions } = parsed;
  const standard = new Map(standardActions.map((a) => [a.id as string, a]));
  const standardSlugs = new Map(standardActions.map((a) => [parseId(a.id)?.slug, a.id as string]));
  const ns = manifest.id;
  const settingRoot = parsed.setting?.root;
  /** Data authored in the setting package (shared, `campaign:` ids) rather than the case. */
  const inSetting = (file: string) => settingRoot !== undefined && file.startsWith(`${settingRoot}/`);
  const errors: LoadError[] = [];
  const err = (file: string, path: DataPath, message: string) => errors.push({ file, path: formatPath(path), message });

  // ---------- Definitions ----------

  const defined = new Map<string, string>(); // id → "file: path"
  const define = (id: string, file: string, path: DataPath) => {
    const where = `${file}: ${formatPath(path)}`;
    const prev = defined.get(id);
    if (prev) err(file, path, `Duplicate id "${id}" (first defined at ${prev})`);
    else defined.set(id, where);
    const p = parseId(id);
    if (inSetting(file)) {
      if (p && p.namespace !== "campaign") err(file, path, `"${id}" is defined by a setting, so it uses the campaign namespace ("campaign:...")`);
    } else if (p && p.namespace !== ns) err(file, path, `"${id}" is defined by ${ns} and must use its namespace ("${ns}:...")`);
    if (isGeneratedId(id)) err(file, path, `"${id}": slugs starting with "gen." are reserved for generated data`);
  };

  c.entities.forEach((l) => define(l.value.id, l.file, [...l.path, "id"]));
  c.characters.forEach((l) => define(l.value.id, l.file, [...l.path, "id"]));
  c.facts.forEach((l) => define(l.value.id, l.file, [...l.path, "id"]));
  c.events.forEach((l) => define(l.value.id, l.file, [...l.path, "id"]));
  c.series.forEach((l) => {
    define(l.value.id, l.file, [...l.path, "id"]);
    l.value.events.forEach((t, j) => define(t.id, l.file, [...l.path, "events", j, "id"]));
  });
  c.rules.forEach((l) => define(l.value.id, l.file, [...l.path, "id"]));
  c.schedule.forEach((l) => define(l.value.id, l.file, [...l.path, "id"]));
  c.actions.forEach((l) => define(l.value.id, l.file, [...l.path, "id"]));
  c.generators.forEach((l) => define(l.value.id, l.file, [...l.path, "id"]));
  c.topics.forEach((l) => define(l.value.id, l.file, [...l.path, "id"]));
  manifest.counters.forEach((ctr, i) => define(ctr.id, MANIFEST, ["counters", i, "id"]));
  manifest.outcomes.forEach((o, i) => define(o.id, MANIFEST, ["outcomes", i, "id"]));

  // Events appended by effects are defined too: they have fixed ids so evidence can trace them.
  const defineTemplates = (effects: readonly Effect[], file: string, base: DataPath) =>
    effects.forEach((e, i) => {
      if (e.type === "appendEvents") e.events.forEach((t, j) => define(t.id, file, [...base, i, "events", j, "id"]));
    });
  c.rules.forEach((l) => defineTemplates(l.value.effects, l.file, [...l.path, "effects"]));
  c.schedule.forEach((l) => defineTemplates(l.value.effects, l.file, [...l.path, "effects"]));

  // ---------- Lookups ----------

  const entityKinds = new Map<string, string>();
  c.entities.forEach((l) => entityKinds.set(l.value.id, l.value.kind));
  c.characters.forEach((l) => entityKinds.set(l.value.id, "character"));
  const facts = new Map(c.facts.map((l) => [l.value.id as string, l.value]));
  const hasLocation = new Set<string>([
    ...c.entities.filter((l) => l.value.initialLocation).map((l) => l.value.id as string),
    ...c.characters.filter((l) => l.value.initialLocation).map((l) => l.value.id as string),
  ]);
  const subsystems = new Set<string>(manifest.subsystems);
  const imports = new Set<string>(manifest.campaign.imports);

  const KIND_DEFINED_BY: Partial<Record<IdKind, string>> = {
    fact: "a fact in truth/",
    evt: "an event in truth/ (or a series template) or an appendEvents effect",
    series: "a series in truth/",
    rule: "a rule in behaviors/",
    sched: "a scheduled change in behaviors/",
    act: "an action in actions/",
    ctr: "a counter in manifest.json",
    gen: "a generator in generators/",
    outcome: "an outcome in manifest.json",
    topic: "a question in knowledge/",
  };

  /** Checks one reference. `expect` narrows the allowed id kinds when the schema allows several. */
  const ref = (id: string, file: string, path: DataPath, expect?: IdKind) => {
    const p = parseId(id);
    if (!p) return; // malformed ids are already reported by the schema
    if (expect && p.kind !== expect) {
      err(file, path, `Expected a "${expect}" id here, got "${id}"`);
      return;
    }
    if (inSetting(file) && p.namespace !== "campaign") {
      err(file, path, `Setting data can't refer to case data ("${id}"): a setting is shared by every case set in it`);
      return;
    }
    if (p.namespace === "campaign" && isEntityIdKind(p.kind)) {
      if (!entityKinds.has(id)) {
        err(file, path, parsed.setting ? `Unknown entity "${id}" (setting "${parsed.setting.manifest.id}" doesn't define it)` : `"${id}" is campaign data: name a setting in manifest.json to use shared places and things`);
      }
      return;
    }
    if (p.namespace !== ns) {
      if (p.namespace !== "campaign") {
        err(file, path, `"${id}" belongs to another case. Cases may reference only their own ids and campaign ids.`);
      } else if (p.kind === "flag") {
        if (!imports.has(id)) err(file, path, `Campaign flag "${id}" is not declared in manifest campaign.imports`);
      } else if (p.kind === "topic") {
        if (!standardTopics.has(id)) err(file, path, `Unknown standard question "${id}" (they are in rules/world-rules.json, interviews.topics)`);
      } else if (p.kind === "act") {
        const a = standard.get(id);
        if (!a) err(file, path, `Unknown standard action "${id}" (standard actions are defined in rules/actions.json)`);
        else if (!subsystems.has(a.subsystem)) err(file, path, `"${id}" belongs to subsystem "${a.subsystem}", which is not listed in manifest.json subsystems`);
      } else {
        err(file, path, `"${id}" refers to campaign data, which isn't loaded yet (campaign layer: milestone 13)`);
      }
      return;
    }
    if (p.kind === "ev") return; // evidence ids are created when records are pulled; checked by the compiler (M2+)
    if (p.kind === "flag") {
      err(file, path, `Flags are campaign-level: use "campaign:flag.${p.slug}"`);
      return;
    }
    if (isEntityIdKind(p.kind)) {
      if (!entityKinds.has(id)) err(file, path, `Unknown entity "${id}" (define it in world/)`);
      return;
    }
    if (!defined.has(id)) err(file, path, `Unknown id "${id}"${KIND_DEFINED_BY[p.kind] ? ` (expected ${KIND_DEFINED_BY[p.kind]})` : ""}`);
  };

  const subsystem = (id: string, file: string, path: DataPath) => {
    if (!subsystems.has(id)) err(file, path, `Subsystem "${id}" is not listed in manifest.json subsystems`);
  };

  /** `afterFiling`: it is checked once the report is filed (endings, hints), so it may ask how the report turned out. */
  const cond = (condition: Condition, file: string, path: DataPath, afterFiling = false) => {
    if (!afterFiling) {
      for (const p of pathsOf(condition, REPORT_OPERATORS, [...path] as (string | number)[])) {
        err(file, p, `"${String(p.at(-1))}" is only for endings (manifest outcomes) and hints: nothing else can react to a report`);
      }
    }
    for (const r of collectRefs(condition, [...path] as (string | number)[])) {
      if (r.role === "subsystem") subsystem(r.id, file, r.path);
      else ref(r.id, file, r.path);
      if (r.path.at(-1) === "established" && facts.get(r.id)?.truth === false) err(file, r.path, `"${r.id}" is false, so no report can establish it`);
    }
  };
  const conds = (list: readonly Condition[] | undefined, file: string, path: DataPath) =>
    list?.forEach((x, i) => cond(x, file, [...path, i]));

  const names = characterNames(c.characters.map((l) => l.value));
  const eventBody = (e: WorldEvent | EventTemplate, file: string, path: DataPath) => {
    e.actors.forEach((a, i) => ref(a, file, [...path, "actors", i]));
    if (e.location) ref(e.location, file, [...path, "location"], "loc");
    e.conveys.forEach((f, i) => ref(f, file, [...path, "conveys", i], "fact"));
    e.unseen?.forEach((ch, i) => {
      ref(ch, file, [...path, "unseen", i]);
      if (e.actors.includes(ch)) err(file, [...path, "unseen", i], `${ch} is an actor of this event, so it can't also be unseen`);
    });
    e.concealed?.forEach((ch, i) => {
      if (!e.actors.includes(ch)) err(file, [...path, "concealed", i], `${ch} must be an actor of this event to be concealed`);
    });
    eventType(e, file, path);
    e.facts.forEach((f, i) => {
      ref(f, file, [...path, "facts", i]);
      if (facts.get(f)?.truth === false) {
        err(file, [...path, "facts", i], `Events establish only true facts; "${f}" is false (assert it through knowledge.lieWith instead)`);
      }
    });
  };

  const eventType = (e: WorldEvent | EventTemplate, file: string, path: DataPath) => {
    const def = vocabulary.eventType(e.type);
    if (!def) return; // unknown types are reported by the vocabulary check
    if (def.requiresLocation && !e.location) err(file, [...path, "location"], `"${e.type}" events need a location`);
    for (const [kind, what, n] of [["phone", "phone", def.phones], ["acct", "account", def.accounts], ["social", "social account", def.socials], ["veh", "vehicle", def.vehicles]] as const) {
      if (n === undefined || e.actors.filter((a) => parseId(a)?.kind === kind).length === n) continue;
      err(file, [...path, "actors"], `"${e.type}" events need exactly ${n === 1 ? `one ${what}` : `${n} ${what}s`} among the actors`);
    }
    if (def.payload) {
      const r = def.payload.safeParse(e.payload);
      if (!r.success) {
        for (const issue of r.error.issues) {
          err(file, [...path, "payload", ...issue.path], `"${e.type}" payload: ${issue.message}`);
        }
        return;
      }
    }
    for (const key of def.said ?? []) {
      const said = e.payload[key];
      if (typeof said === "string") for (const problem of saidProblems(said, names)) err(file, [...path, "payload", key], problem);
    }
    for (const pr of def.refs?.(e.payload) ?? []) {
      ref(pr.id, file, [...path, "payload", pr.key]);
      if (pr.mustBeActor && !e.actors.includes(pr.id)) {
        err(file, [...path, "payload", pr.key], `"${pr.id}" must also be listed in actors`);
      }
    }
  };

  const effects = (list: readonly Effect[], file: string, path: DataPath) =>
    list.forEach((e, i) => {
      const p = [...path, i];
      switch (e.type) {
        case "adjustCounter":
          return ref(e.counter, file, [...p, "counter"]);
        case "relocateEntity": {
          ref(e.entity, file, [...p, "entity"]);
          ref(e.to, file, [...p, "to"]);
          if (entityKinds.has(e.entity) && !hasLocation.has(e.entity)) {
            err(file, [...p, "entity"], `"${e.entity}" has no initialLocation, so it can't be relocated (give it one in world/)`);
          }
          const logged = list.some(
            (x) => x.type === "appendEvents" && x.events.some((t) => t.type === "entity_relocated" && t.payload["entity"] === e.entity && t.location === e.to),
          );
          if (!logged) {
            err(file, [...p], `Log the move: add an appendEvents effect with an "entity_relocated" event for "${e.entity}" (location "${e.to}") to this effect list`);
          }
          return;
        }
        case "shiftScheduled":
          return ref(e.target, file, [...p, "target"]);
        case "appendEvents":
          return e.events.forEach((t, j) => eventBody(t, file, [...p, "events", j]));
      }
    });

  const sourceTypes = new Map(c.entities.filter((l) => l.value.kind === "source").map((l) => [l.value.id as string, l.value.attrs["sourceType"]]));
  const consent = (a: ConsentAuthority, file: string, path: DataPath) => {
    // A setting's businesses may keep records a case doesn't use.
    if (!inSetting(file)) subsystem(a.subsystem, file, [...path, "subsystem"]);
    a.sourceIds.forEach((s, j) => {
      ref(s, file, [...path, "sourceIds", j]);
      const owner = SOURCE_TYPE_REGISTRY.get(String(sourceTypes.get(s)))?.owner;
      if (owner !== undefined && owner !== a.subsystem) err(file, [...path, "subsystem"], `"${s}" keeps records for "${owner}", not "${a.subsystem}"`);
    });
    conds(a.when, file, [...path, "when"]);
  };

  // ---------- Walk everything ----------

  /** Refs of an entity, each reported where it was written (the case can add to a setting's entity). */
  const refAt = (l: Located<unknown>, id: string, part: DataPath) => {
    const at = place(l, part);
    ref(id, at.file, at.path);
  };
  const consentsOf = (l: Located<unknown>, list: readonly ConsentAuthority[] | undefined, key: string) =>
    list?.forEach((a, i) => {
      const at = place(l, [key, i]);
      consent(a, at.file, at.path);
    });

  for (const l of c.entities) {
    const e = l.value;
    e.links.forEach((k, i) => refAt(l, k.to, ["links", i, "to"]));
    if (e.initialLocation) refAt(l, e.initialLocation, ["initialLocation"]);
    consentsOf(l, e.consentAuthority, "consentAuthority");
  }
  manifest.exigency?.forEach((x, i) => {
    ref(x.subject, MANIFEST, ["exigency", i, "subject"]);
    conds(x.when, MANIFEST, ["exigency", i, "when"]);
  });

  const travelSeen = new Map<string, string>();
  for (const { value: t, file, path } of c.travel) {
    t.between.forEach((l, i) => ref(l, file, [...path, "between", i], "loc"));
    const key = travelPairKey(t.between[0], t.between[1]);
    const prev = travelSeen.get(key);
    if (prev) err(file, [...path, "between"], `Travel between these locations is already given (${prev})`);
    else travelSeen.set(key, `${file}: ${formatPath(path)}`);
  }

  for (const { value: g, file, path } of c.generators) {
    generatorDef(g.type).check(g, {
      ref: (id, p, expect) => ref(id, file, [...path, ...p], expect),
      subsystem: (id, p) => subsystem(id, file, [...path, ...p]),
      err: (p, message) => err(file, [...path, ...p], message),
      vocabulary,
    });
  }
  for (const extra of c.generators.filter((l) => l.value.type === "phone_life").slice(1)) {
    err(extra.file, [...extra.path, "type"], "The case already has a phone_life generator: put all its contacts in one");
  }
  for (const extra of c.generators.filter((l) => l.value.type === "social_life").slice(1)) {
    err(extra.file, [...extra.path, "type"], "The case already has a social_life generator: one covers every account");
  }
  if (c.generators.length > 0 && !manifest.t0Calendar) {
    err(MANIFEST, ["t0Calendar"], "Cases with generators need t0Calendar (generators follow the time of day and the day of the week)");
  }

  const knowledgeSeen = new Map<string, Set<string>>();
  const knowledgeEntry = (
    charId: string,
    k: { factId: string; asserts?: boolean | undefined; disclosure: { lieWith?: string | undefined; unlockedBy?: Condition[] | undefined; topics?: TopicMatch[] | undefined } },
    file: string,
    path: DataPath,
  ) => {
    ref(k.factId, file, [...path, "factId"]);
    if (k.asserts && facts.get(k.factId)?.truth === true) {
      err(file, [...path, "asserts"], `An in-world lie must be a false fact; "${k.factId}" is true`);
    }
    const seen = knowledgeSeen.get(charId) ?? new Set<string>();
    if (seen.has(k.factId)) err(file, [...path, "factId"], `${charId} already has a knowledge entry for "${k.factId}"`);
    seen.add(k.factId);
    knowledgeSeen.set(charId, seen);
    if (k.disclosure.lieWith) {
      ref(k.disclosure.lieWith, file, [...path, "disclosure", "lieWith"]);
      if (facts.get(k.disclosure.lieWith)?.truth === true) {
        err(file, [...path, "disclosure", "lieWith"], `lieWith must point to a false fact; "${k.disclosure.lieWith}" is true`);
      }
    }
    conds(k.disclosure.unlockedBy, file, [...path, "disclosure", "unlockedBy"]);
    k.disclosure.topics?.forEach((t, i) => {
      const at = [...path, "disclosure", "topics", i];
      if (typeof t === "string") return ref(t, file, at);
      ref(t.topic, file, [...at, "topic"]);
      if (t.subject) ref(t.subject, file, [...at, "subject"]);
    });
  };

  const alwaysOrWhen = (w: AlwaysOrWhen | undefined, file: string, path: DataPath) => {
    if (w !== undefined && w !== true) conds(w, file, path);
  };

  for (const l of c.characters) {
    const ch = l.value;
    ch.links.forEach((k, i) => refAt(l, k.to, ["links", i, "to"]));
    if (ch.initialLocation) refAt(l, ch.initialLocation, ["initialLocation"]);
    if (ch.profile.job) refAt(l, ch.profile.job, ["profile", "job"]);
    ch.profile.routine.forEach((r, i) => refAt(l, r.location, ["profile", "routine", i, "location"]));
    ch.charges?.forEach((x, i) =>
      x.facts.forEach((f, j) => {
        refAt(l, f, ["charges", i, "facts", j]);
        const at = place(l, ["charges", i, "facts", j]);
        if (facts.get(f)?.truth === false) err(at.file, at.path, `A charge is made up of true facts; "${f}" is false`);
      }),
    );
    ch.secrets.forEach((s, i) => refAt(l, s.factId, ["secrets", i, "factId"]));
    ch.knowledge.forEach((k, i) => knowledgeEntry(ch.id, k, l.file, [...l.path, "knowledge", i]));
    for (const key of ["refuses", "unreachable"] as const) {
      const at = place(l, ["interview", key]);
      alwaysOrWhen(ch.interview?.[key], at.file, at.path);
    }
    consentsOf(l, ch.consentAuthority, "consentAuthority");
    consentsOf(l, ch.offers, "offers");
    const own = new Set<string>(ch.consentAuthority.flatMap((a) => a.sourceIds));
    ch.offers?.forEach((a, i) =>
      a.sourceIds.forEach((s, j) => {
        const at = place(l, ["offers", i, "sourceIds", j]);
        if (own.has(s)) err(at.file, at.path, `${ch.id} has authority over "${s}" (consentAuthority): \`offers\` is for what isn't theirs to give`);
      }),
    );
  }

  for (const { value: ks, file, path } of c.knowledge) {
    ref(ks.character, file, [...path, "character"]);
    ks.entries.forEach((k, i) => knowledgeEntry(ks.character, k, file, [...path, "entries", i]));
  }

  for (const { value: f, file, path } of c.facts) {
    f.about.forEach((id, i) => ref(id, file, [...path, "about", i]));
    f.refutedBy?.forEach((id, i) => {
      ref(id, file, [...path, "refutedBy", i]);
      if (facts.get(id)?.truth === false) err(file, [...path, "refutedBy", i], `"${id}" is false itself, so it exposes nothing`);
    });
    if (f.truth && f.refutedBy) err(file, [...path, "refutedBy"], "Only a false fact can be exposed");
    f.claims.forEach((x, i) => {
      for (const [key, list] of Object.entries(x.answers)) {
        if (Array.isArray(list)) list.forEach((id, j) => parseId(id) && ref(id, file, [...path, "claims", i, "answers", key, j]));
      }
    });
    f.absences.forEach((x, i) => {
      ref(x.action, file, [...path, "absences", i, "action"]);
      if (x.target) ref(x.target, file, [...path, "absences", i, "target"]);
    });
    f.pointers.forEach((m, i) => {
      for (const r of matchRefs(m, [...path, "pointers", i] as (string | number)[])) (r.role === "subsystem" ? subsystem : ref)(r.id, file, r.path);
    });
  }
  for (const { value: h, file, path } of c.hints) cond(h.when, file, [...path, "when"], true);
  for (const { value: t, file, path } of c.topics) conds(t.availableWhen, file, [...path, "availableWhen"]);
  for (const { value: t, file, path } of c.interviews) {
    ref(t.character, file, [...path, "character"]);
    if (t.opening !== undefined) for (const w of wordingConditions(t.opening)) cond(w.condition, file, [...path, "opening", ...w.path]);
    t.statements.forEach((s, i) => {
      ref(s.factId, file, [...path, "statements", i, "factId"]);
      for (const w of wordingConditions(s.text)) cond(w.condition, file, [...path, "statements", i, "text", ...w.path]);
    });
  }

  for (const { value: t, file, path } of c.interviews) {
    t.consents?.forEach((s, i) => {
      ref(s.source, file, [...path, "consents", i, "source"]);
      for (const w of wordingConditions(s.text)) cond(w.condition, file, [...path, "consents", i, "text", ...w.path]);
    });
  }

  for (const { value: e, file, path } of c.events) eventBody(e, file, path);

  // Event series: slot references resolve, and every template is valid with every slot value.
  for (const { value: sr, file, path } of c.series) {
    if (sr.recurrence.weekly && !manifest.t0Calendar) {
      err(file, [...path, "recurrence", "weekly"], "Weekly series need the manifest's t0Calendar (to know which day is which)");
    }
    const slotNames = Object.keys(sr.slots);
    let refsOk = true;
    sr.events.forEach((t, j) => {
      for (const r of slotRefs(t)) {
        const slot = sr.slots[r.slot];
        if (!slot) {
          refsOk = false;
          err(file, [...path, "events", j, ...r.path], `No slot "${r.slot}" in this series${slotNames.length ? ` (slots: ${slotNames.join(", ")})` : ""}`);
        } else {
          slot.values.forEach((v, k) => {
            if (v[r.field] === undefined) {
              refsOk = false;
              err(file, [...path, "slots", r.slot, "values", k], `"$${r.slot}.${r.field}" is used, but this value has no "${r.field}"`);
            } else if (r.path[0] !== "payload" && !parseId(String(v[r.field]))) {
              refsOk = false;
              err(file, [...path, "slots", r.slot, "values", k, r.field], `"$${r.slot}.${r.field}" is used in ${String(r.path[0])}, so it must be an entity id`);
            }
          });
        }
      }
    });
    if (!refsOk) continue;
    const rounds = Math.max(1, ...Object.values(sr.slots).map((x) => x.values.length));
    for (let k = 0; k < rounds; k++) {
      const values = Object.fromEntries(Object.entries(sr.slots).map(([name, x]) => [name, x.values[k % x.values.length]!]));
      sr.events.forEach((t, j) => eventBody(substituteSlots(t, values) as unknown as EventTemplate, file, [...path, "events", j]));
    }
    // No authored id may look like an occurrence's id.
    sr.events.forEach((t, j) => {
      for (const id of defined.keys()) {
        if (id !== t.id && isInstanceOf(id, t.id)) err(file, [...path, "events", j, "id"], `"${id}" collides with the ids this series generates ("${t.id}.s1", "${t.id}.s2", ...)`);
      }
    });
  }

  for (const { value: r, file, path } of c.rules) {
    if (r.owner) ref(r.owner, file, [...path, "owner"]);
    cond(r.trigger, file, [...path, "trigger"]);
    if (r.unless) cond(r.unless, file, [...path, "unless"]);
    effects(r.effects, file, [...path, "effects"]);
  }

  for (const { value: s, file, path } of c.schedule) {
    if (s.when) cond(s.when, file, [...path, "when"]);
    effects(s.effects, file, [...path, "effects"]);
  }

  for (const { value: a, file, path } of c.actions) {
    const shadowed = standardSlugs.get(parseId(a.id)?.slug);
    if (shadowed) {
      err(file, [...path, "id"], `"${a.id}" redefines the standard action "${shadowed}". Use it directly; change its cost only through overrides/ with an in-world reason.`);
    }
    subsystem(a.subsystem, file, [...path, "subsystem"]);
    conds(a.prerequisites, file, [...path, "prerequisites"]);
    conds(a.availability, file, [...path, "availability"]);
    conds(a.authorization?.justification, file, [...path, "authorization", "justification"]);
    a.effects.forEach((e, i) => ref(e.counter, file, [...path, "effects", i, "counter"]));
  }

  // Repeatable rules append `<template id>.n<k>`: no authored id may look like one of those.
  for (const { value: r, file, path } of c.rules) {
    if (r.once) continue;
    r.effects.forEach((e, i) => {
      if (e.type !== "appendEvents") return;
      e.events.forEach((t, j) => {
        for (const id of defined.keys()) {
          if (isRepeatInstanceOf(id, t.id)) err(file, [...path, "effects", i, "events", j, "id"], `"${id}" collides with the ids this repeatable rule generates ("${t.id}.n1", "${t.id}.n2", ...)`);
        }
      });
    });
  }

  const priorities = new Map<number, string>();
  manifest.outcomes.filter((o) => o.goal).slice(1).forEach((o) => err(MANIFEST, ["outcomes", manifest.outcomes.indexOf(o), "goal"], "A case has one best ending, and another outcome is marked already"));
  manifest.outcomes.forEach((o, i) => {
    cond(o.trigger, MANIFEST, ["outcomes", i, "trigger"], true);
    const prev = priorities.get(o.priority);
    if (prev) err(MANIFEST, ["outcomes", i, "priority"], `Priority ${o.priority} is already used by "${prev}"; priorities must be unique`);
    else priorities.set(o.priority, o.id);
  });

  if (manifest.startLocation) ref(manifest.startLocation, MANIFEST, ["startLocation"], "loc");
  manifest.knownAtStart.forEach((id, i) => ref(id, MANIFEST, ["knownAtStart", i]));
  manifest.recordsAtStart.forEach((id, i) => ref(id, MANIFEST, ["recordsAtStart", i], "evt"));

  const flagNs = (id: string, file: string, path: DataPath) => {
    if (parseId(id)?.namespace !== "campaign") err(file, path, `Campaign flags must use the "campaign" namespace`);
  };
  manifest.campaign.imports.forEach((f, i) => flagNs(f, MANIFEST, ["campaign", "imports", i]));
  manifest.campaign.exports.forEach((f, i) => flagNs(f, MANIFEST, ["campaign", "exports", i]));
  Object.keys(campaign.flags).forEach((f) => flagNs(f, "<campaign context>", ["flags", f]));

  // A series template is checked once per slot value: report each problem once.
  const seen = new Set<string>();
  return errors.filter((e) => {
    const k = `${e.file}|${e.path}|${e.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
