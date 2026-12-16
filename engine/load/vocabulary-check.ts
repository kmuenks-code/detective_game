import type { EventTemplate, WorldEvent } from "../model/event";
import type { EntityKind } from "../model/ids";
import {
  KNOWN_SUBSYSTEMS,
  SOURCE_TYPE_REGISTRY,
  isImplemented,
  suggest,
} from "../subsystems/vocabulary";
import type { CaseVocabulary } from "../subsystems/case-vocabulary";
import type { ParsedCase } from "./case-package";
import { formatPath, place, type DataPath, type LoadError, type Located } from "./errors";

const MANIFEST = "manifest.json";

export interface VocabularyReport {
  errors: LoadError[];
  warnings: LoadError[];
  /** Registered names the case uses, by owning subsystem (`core` excluded). */
  use: Record<string, string[]>;
}

/**
 * Checked vocabulary (DESIGN §9 milestone 4). Every event type, entity attribute, link type and
 * source type the case uses must be registered by some subsystem, or declared as data (a
 * `vocabulary/` folder, or rules/vocabulary.json):
 *   - an unknown name is an error (with the closest registered name), so a typo can't hide evidence
 *   - an attribute value must match its registered schema
 *   - a link must join the kinds of entity it is registered for
 *   - a name owned by a built subsystem the manifest doesn't list is a warning (its records won't exist)
 * Names owned by subsystems that aren't built yet are accepted; `case:check` lists them.
 */
export function checkVocabulary(parsed: ParsedCase, vocabulary: CaseVocabulary): VocabularyReport {
  const { manifest, collections: c } = parsed;
  const errors: LoadError[] = [];
  const err = (file: string, path: DataPath, message: string) => errors.push({ file, path: formatPath(path), message });
  const used = new Map<string, Set<string>>();
  const use = (owner: string, name: string) => {
    if (owner === "core") return;
    const s = used.get(owner) ?? new Set<string>();
    s.add(name);
    used.set(owner, s);
  };

  manifest.subsystems.forEach((s, i) => {
    if (!KNOWN_SUBSYSTEMS.has(s)) err(MANIFEST, ["subsystems", i], `Unknown subsystem "${s}"${suggest(s, KNOWN_SUBSYSTEMS)}`);
  });

  const kinds = new Map<string, EntityKind>();
  c.entities.forEach((l) => kinds.set(l.value.id, l.value.kind));
  c.characters.forEach((l) => kinds.set(l.value.id, "character"));

  const entity = (e: { id: string; kind: EntityKind; attrs: Record<string, unknown>; links: readonly { rel: string; to: string }[] }, l0: Located<unknown>) => {
    const at = (part: DataPath, message: string) => {
      const { file, path } = place(l0, part);
      err(file, path, message);
    };
    const sourceTypeRaw = e.attrs["sourceType"];
    const sourceType = typeof sourceTypeRaw === "string" ? sourceTypeRaw : undefined;
    if (e.kind === "source") {
      if (sourceType === undefined) at(["attrs"], `A source needs attrs.sourceType${suggest("", SOURCE_TYPE_REGISTRY.keys())}`);
      else {
        const st = SOURCE_TYPE_REGISTRY.get(sourceType);
        if (!st) at(["attrs", "sourceType"], `Unknown source type "${sourceType}"${suggest(sourceType, SOURCE_TYPE_REGISTRY.keys())}`);
        else use(st.owner, `sourceType ${sourceType}`);
      }
    }
    const allowed = vocabulary.attrsFor(e.kind, sourceType);
    for (const [name, value] of Object.entries(e.attrs)) {
      const a = allowed.find((x) => x.def.name === name);
      if (!a) {
        const noun = e.kind === "source" && sourceType ? `${sourceType} source` : e.kind.replace("_", " ");
        const what = `${/^[aeiou]/.test(noun) ? "an" : "a"} ${noun}`;
        at(["attrs", name], `Unknown attribute "${name}" for ${what}${suggest(name, allowed.map((x) => x.def.name))}`);
        continue;
      }
      use(a.owner, `attrs.${name}`);
      const r = a.def.schema.safeParse(value);
      if (!r.success) at(["attrs", name], `attrs.${name}: ${r.error.issues[0]?.message ?? "invalid value"}`);
    }
    e.links.forEach((l, i) => {
      const def = vocabulary.links.get(l.rel);
      if (!def) {
        at(["links", i, "rel"], `Unknown link type "${l.rel}"${suggest(l.rel, vocabulary.links.keys())}`);
        return;
      }
      use(def.owner, `link ${l.rel}`);
      if (!def.def.from.includes(e.kind)) {
        at(["links", i, "rel"], `"${l.rel}" links go from ${def.def.from.join(" / ")}, not from a ${e.kind}`);
      }
      const toKind = kinds.get(l.to);
      if (toKind && !def.def.to.includes(toKind)) {
        at(["links", i, "to"], `"${l.rel}" links go to ${def.def.to.join(" / ")}, not to a ${toKind}`);
      }
    });
  };

  c.entities.forEach((l) => entity(l.value, l));
  c.characters.forEach((l) => entity(l.value, l));

  const eventType = (e: Pick<WorldEvent | EventTemplate, "type">, file: string, path: DataPath) => {
    const reg = vocabulary.eventTypes.get(e.type);
    if (!reg) err(file, [...path, "type"], `Unknown event type "${e.type}"${suggest(e.type, vocabulary.eventTypes.keys())}`);
    else use(reg.owner, e.type);
  };
  c.events.forEach((l) => eventType(l.value, l.file, l.path));
  c.series.forEach((l) => l.value.events.forEach((t, j) => eventType(t, l.file, [...l.path, "events", j])));
  for (const l of [...c.rules, ...c.schedule]) {
    l.value.effects.forEach((e, i) => {
      if (e.type === "appendEvents") e.events.forEach((t, j) => eventType(t, l.file, [...l.path, "effects", i, "events", j]));
    });
  }

  const listed = new Set<string>(manifest.subsystems);
  const warnings: LoadError[] = [];
  const out: Record<string, string[]> = {};
  for (const owner of [...used.keys()].sort()) {
    const names = [...used.get(owner)!].sort();
    out[owner] = names;
    if (isImplemented(owner) && !listed.has(owner)) {
      warnings.push({
        file: MANIFEST,
        path: "subsystems",
        message: `The case uses names that subsystem "${owner}" reads (${names.join(", ")}), but manifest.json subsystems doesn't list it, so its records and actions aren't available`,
      });
    }
  }
  return { errors, warnings, use: out };
}
