import { z } from "zod";
import { formatPath, type LoadError, type Located } from "../load/errors";
import type { EventTypes } from "../model/event-types";
import { ENTITY_ID_KIND, EntityId, parseId, type EntityKind } from "../model/ids";
import { RECORD_DOER, RECORD_END, type AttributeDecl, type DeclaredField, type EventTypeDecl, type LinkTypeDecl, type RecordKindDecl } from "../model/vocabulary";
import { RECORD_KINDS } from "./business-records.vocab";
import { Party, partyRef, refIf, type AttrDef, type EventTypeDef, type LinkDef, type Presence } from "./vocab-types";
import { ATTR_REGISTRY, EVENT_TYPE_REGISTRY, LINK_REGISTRY, type Owned } from "./vocabulary";

/**
 * Every name one case may use: the engine's own (vocabulary.ts) and those declared as data, by the
 * shared rules, the setting and the case (engine/model/vocabulary.ts). Built once when the case is
 * loaded and carried by it, so nothing looks a name up without saying for which case.
 */

/** Declared names belong to no subsystem: they need none to be listed. */
export const DECLARED_OWNER = "core";

export interface DeclaredVocabulary {
  eventTypes: readonly EventTypeDecl[];
  linkTypes: readonly LinkTypeDecl[];
  attributes: readonly AttributeDecl[];
  recordKinds: readonly RecordKindDecl[];
}

export const NO_DECLARATIONS: DeclaredVocabulary = { eventTypes: [], linkTypes: [], attributes: [], recordKinds: [] };

export class CaseVocabulary implements EventTypes {
  readonly eventTypes: ReadonlyMap<string, Owned<EventTypeDef>>;
  readonly links: ReadonlyMap<string, Owned<LinkDef>>;
  readonly attrs: readonly Owned<AttrDef>[];
  /** Kinds of business record declared as data, by name. */
  readonly recordKinds: ReadonlyMap<string, RecordKindDecl>;

  /** `declared` must already be checked (`buildVocabulary`). */
  constructor(readonly declared: DeclaredVocabulary = NO_DECLARATIONS) {
    const own = <T>(def: T): Owned<T> => ({ def, owner: DECLARED_OWNER });
    this.eventTypes = new Map([...EVENT_TYPE_REGISTRY, ...declared.eventTypes.map((d) => [d.name, own(eventTypeOf(d))] as const)]);
    this.links = new Map([...LINK_REGISTRY, ...declared.linkTypes.map((d) => [d.name, own(linkOf(d))] as const)]);
    this.attrs = [...ATTR_REGISTRY, ...declared.attributes.map((d) => own(attrOf(d)))];
    this.recordKinds = new Map(declared.recordKinds.map((d) => [d.name, d]));
  }

  eventType(type: string): EventTypeDef | undefined {
    return this.eventTypes.get(type)?.def;
  }

  /** The subsystem that registered an event type (`core` for engine-wide and declared types). */
  ownerOf(type: string): string | undefined {
    return this.eventTypes.get(type)?.owner;
  }

  presence(type: string): Presence {
    return this.eventType(type)?.presence ?? "colocated";
  }

  link(rel: string): LinkDef | undefined {
    return this.links.get(rel)?.def;
  }

  /** The attribute definitions that apply to an entity of this kind (and source type). */
  attrsFor(kind: EntityKind, sourceType: unknown): Owned<AttrDef>[] {
    return this.attrs.filter(
      (a) => a.def.kinds.includes(kind) && (a.def.sourceTypes === undefined || (typeof sourceType === "string" && a.def.sourceTypes.includes(sourceType))),
    );
  }
}

// ---------- From declaration to definition ----------

function fieldSchema(f: DeclaredField): z.ZodType {
  switch (f.type) {
    case "text":
      return z.string().trim().min(1);
    case "number":
      return z.number();
    case "enum":
      return z.enum(f.options as [string, ...string[]]);
    case "person":
      return Party;
    case "entity": {
      const kinds = f.kinds.map((k) => ENTITY_ID_KIND[k]);
      return EntityId.refine((id) => kinds.includes(parseId(id)!.kind), { message: `Expected the id of a ${f.kinds.join(" or ")}` });
    }
  }
}

function eventTypeOf(d: EventTypeDecl): EventTypeDef {
  const fields = Object.entries(d.payload);
  return {
    presence: d.presence,
    ...(d.requiresLocation ? { requiresLocation: true } : {}),
    ...(d.observable ? {} : { observable: false }),
    ...(d.living ? { living: true } : {}),
    payload: z.strictObject(Object.fromEntries(fields.map(([name, f]) => [name, f.optional ? fieldSchema(f).optional() : fieldSchema(f)]))),
    refs: (p) => fields.flatMap(([name, f]) => (f.type === "person" ? partyRef(name, p[name]) : f.type === "entity" ? refIf(name, p[name]) : [])),
    doc: d.doc,
  };
}

const linkOf = (d: LinkTypeDecl): LinkDef => ({ from: d.from, to: d.to, doc: d.doc, ...(d.connects ? { connects: true } : {}), ...(d.single ? { single: true } : {}), ...(d.relation ? { relation: d.relation } : {}) });

function attrOf(d: AttributeDecl): AttrDef {
  const schema = { text: z.string().trim().min(1), number: z.number(), boolean: z.boolean(), enum: z.enum((d.options ?? ["none"]) as [string, ...string[]]) }[d.type];
  return { name: d.name, kinds: d.kinds, schema, doc: d.doc, ...(d.public ? { public: true } : {}) };
}

// ---------- Checking declarations ----------

/** Declarations with where each was written: shared ones first, then the setting's, then the case's. */
export type LocatedVocabulary = { readonly [K in keyof DeclaredVocabulary]: readonly Located<DeclaredVocabulary[K][number]>[] };

/**
 * Merges declared names with the engine's. A name means one thing everywhere, so nothing can be
 * declared twice, whoever declared it first. What is rejected is left out, so that one mistake
 * gives one error.
 */
export function buildVocabulary(located: LocatedVocabulary): { vocabulary: CaseVocabulary; errors: LoadError[] } {
  const errors: LoadError[] = [];
  const err = (l: Located<unknown>, path: readonly PropertyKey[], message: string) => errors.push({ file: l.file, path: formatPath([...l.path, ...path]), message });

  const unique = <T extends { name: string }>(list: readonly Located<T>[], what: string, builtIn: (d: T) => boolean): Located<T>[] => {
    const seen = new Map<string, Located<T>>();
    return list.filter((l) => {
      const prev = seen.get(l.value.name);
      if (builtIn(l.value)) err(l, ["name"], `${what} "${l.value.name}" is already part of the engine: use it as it is, or pick another name`);
      else if (prev) err(l, ["name"], `${what} "${l.value.name}" is already declared (${prev.file}: ${formatPath(prev.path)})`);
      else {
        seen.set(l.value.name, l);
        return true;
      }
      return false;
    });
  };

  const eventTypes = unique(located.eventTypes, "Event type", (d) => EVENT_TYPE_REGISTRY.has(d.name));
  const linkTypes = unique(located.linkTypes, "Link type", (d) => LINK_REGISTRY.has(d.name));
  const attributes = unique(located.attributes, "Attribute", (d) => ATTR_REGISTRY.some((a) => a.def.name === d.name && a.def.kinds.some((k) => d.kinds.includes(k))));
  for (const l of linkTypes) {
    const person = (k: readonly string[]) => k.every((x) => x === "character");
    if (l.value.relation && !(person(l.value.from) && person(l.value.to))) err(l, ["relation"], "`relation` is for links between characters");
  }

  const events = new Map(eventTypes.map((l) => [l.value.name, l.value]));
  const recorded = new Map<string, string>();
  const recordKinds = unique(located.recordKinds, "Record kind", (d) => (RECORD_KINDS as readonly string[]).includes(d.name)).filter((l) => {
    const d = l.value;
    const event = events.get(d.event);
    const prev = recorded.get(d.event);
    if (!event) err(l, ["event"], `"${d.event}" must be an event type declared here, in the setting or in rules/vocabulary.json: the engine's own already have their records`);
    else if (prev) err(l, ["event"], `"${d.event}" already has a kind of record ("${prev}")`);
    else {
      recorded.set(d.event, d.name);
      d.columns.forEach((c, i) => {
        if (c.from === RECORD_DOER || c.from === RECORD_END) {
          if (event.payload[c.from]) err(l, ["columns", i, "from"], `"${c.from}" means ${c.from === RECORD_DOER ? "who did it" : "when it ended"}, so the payload field needs another name`);
          return;
        }
        const f = event.payload[c.from];
        if (!f) err(l, ["columns", i, "from"], `"${d.event}" has no payload field "${c.from}" (it has: ${[...Object.keys(event.payload), RECORD_DOER, RECORD_END].join(", ")})`);
        else if (f.type === "entity") err(l, ["columns", i, "from"], `A record can't show "${c.from}": it holds an id. Use a "person" or "text" field for what is written down`);
      });
      return true;
    }
    return false;
  });

  const plain = <T>(list: readonly Located<T>[]): T[] => list.map((l) => l.value);
  const vocabulary = new CaseVocabulary({ eventTypes: plain(eventTypes), linkTypes: plain(linkTypes), attributes: plain(attributes), recordKinds: errors.length ? [] : plain(recordKinds) });
  return { vocabulary, errors };
}
