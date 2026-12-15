import type { EventTemplate, WorldEvent } from "../model/event";
import type { EntityKind } from "../model/ids";
import {
  EVENT_TYPE_REGISTRY,
  KNOWN_SUBSYSTEMS,
  LINK_REGISTRY,
  SOURCE_TYPE_REGISTRY,
  attrsFor,
  isImplemented,
  suggest,
} from "../subsystems/vocabulary";
import type { ParsedCase } from "./case-package";
import { formatPath, type DataPath, type LoadError } from "./errors";

const MANIFEST = "manifest.json";

export interface VocabularyReport {
  errors: LoadError[];
  warnings: LoadError[];
  /** Registered names the case uses, by owning subsystem (`core` excluded). */
  use: Record<string, string[]>;
}

/**
 * Checked vocabulary (DESIGN §9 milestone 4). Every event type, entity attribute, link type and
 * source type the case uses must be registered by some subsystem:
 *   - an unknown name is an error (with the closest registered name), so a typo can't hide evidence
 *   - an attribute value must match its registered schema
 *   - a link must join the kinds of entity it is registered for
 *   - a name owned by a built subsystem the manifest doesn't list is a warning (its records won't exist)
 * Names owned by subsystems that aren't built yet are accepted; `case:check` lists them.
 */
export function checkVocabulary(parsed: ParsedCase): VocabularyReport {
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

  const entity = (e: { id: string; kind: EntityKind; attrs: Record<string, unknown>; links: readonly { rel: string; to: string }[] }, file: string, path: DataPath) => {
    const sourceTypeRaw = e.attrs["sourceType"];
    const sourceType = typeof sourceTypeRaw === "string" ? sourceTypeRaw : undefined;
    if (e.kind === "source") {
      if (sourceType === undefined) err(file, [...path, "attrs"], `A source needs attrs.sourceType${suggest("", SOURCE_TYPE_REGISTRY.keys())}`);
      else {
        const st = SOURCE_TYPE_REGISTRY.get(sourceType);
        if (!st) err(file, [...path, "attrs", "sourceType"], `Unknown source type "${sourceType}"${suggest(sourceType, SOURCE_TYPE_REGISTRY.keys())}`);
        else use(st.owner, `sourceType ${sourceType}`);
      }
    }
    const allowed = attrsFor(e.kind, sourceType);
    for (const [name, value] of Object.entries(e.attrs)) {
      const a = allowed.find((x) => x.def.name === name);
      if (!a) {
        const noun = e.kind === "source" && sourceType ? `${sourceType} source` : e.kind.replace("_", " ");
        const what = `${/^[aeiou]/.test(noun) ? "an" : "a"} ${noun}`;
        err(file, [...path, "attrs", name], `Unknown attribute "${name}" for ${what}${suggest(name, allowed.map((x) => x.def.name))}`);
        continue;
      }
      use(a.owner, `attrs.${name}`);
      const r = a.def.schema.safeParse(value);
      if (!r.success) err(file, [...path, "attrs", name], `attrs.${name}: ${r.error.issues[0]?.message ?? "invalid value"}`);
    }
    e.links.forEach((l, i) => {
      const def = LINK_REGISTRY.get(l.rel);
      if (!def) {
        err(file, [...path, "links", i, "rel"], `Unknown link type "${l.rel}"${suggest(l.rel, LINK_REGISTRY.keys())}`);
        return;
      }
      use(def.owner, `link ${l.rel}`);
      if (!def.def.from.includes(e.kind)) {
        err(file, [...path, "links", i, "rel"], `"${l.rel}" links go from ${def.def.from.join(" / ")}, not from a ${e.kind}`);
      }
      const toKind = kinds.get(l.to);
      if (toKind && !def.def.to.includes(toKind)) {
        err(file, [...path, "links", i, "to"], `"${l.rel}" links go to ${def.def.to.join(" / ")}, not to a ${toKind}`);
      }
    });
  };

  c.entities.forEach((l) => entity(l.value, l.file, l.path));
  c.characters.forEach((l) => entity(l.value, l.file, l.path));

  const eventType = (e: Pick<WorldEvent | EventTemplate, "type">, file: string, path: DataPath) => {
    const reg = EVENT_TYPE_REGISTRY.get(e.type);
    if (!reg) err(file, [...path, "type"], `Unknown event type "${e.type}"${suggest(e.type, EVENT_TYPE_REGISTRY.keys())}`);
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
