import { z } from "zod";
import type { WorldEvent } from "../model/event";
import { RECORD_DOER, RECORD_END, type DeclaredField, type EventTypeDecl, type RecordKindDecl } from "../model/vocabulary";
import { GameTime } from "../model/time";
import type { EvidenceDraft } from "../runtime/resolvers";
import type { CaseVocabulary } from "./case-vocabulary";
import type { ColumnSpec, EvidenceSpec } from "./types";

/**
 * Written records of single events: which event, what the record shows, and how it is read off.
 * The engine writes some out in code (business-records.ts); the rest are declared as data
 * (engine/model/vocabulary.ts) and turned into the same shape here. For any subsystem that keeps
 * logs of this kind.
 */
export interface RecordSpec {
  event: string;
  spec: EvidenceSpec;
  /** The record's data, given how to write a name. */
  read(e: WorldEvent, name: (party: unknown) => string | null): EvidenceDraft["view"]["data"];
}

/** A person's name as written down, or null when it isn't. */
export const WrittenName = z.string().nullable();

/** The first person an event has as an actor: who did it. */
export const doerOf = (e: WorldEvent) => e.actors.find((a) => /:char\./.test(a));

function columnOf(from: string, label: string, field: DeclaredField | undefined): { column: ColumnSpec; schema: z.ZodType } {
  if (from === RECORD_DOER) return { column: { key: from, label, format: "name" }, schema: WrittenName };
  if (from === RECORD_END) return { column: { key: from, label, format: "time" }, schema: GameTime.nullable() };
  switch (field!.type) {
    case "person":
      return { column: { key: from, label, format: "name" }, schema: WrittenName };
    case "number":
      return { column: { key: from, label, format: "number" }, schema: z.number().nullable() };
    default:
      return { column: { key: from, label, format: field!.type === "enum" ? "enum" : "text" }, schema: z.string().nullable() };
  }
}

/** A declared kind of record. The declaration has been checked (`buildVocabulary`), so its columns exist. */
export function declaredRecord(kind: RecordKindDecl, event: EventTypeDecl): RecordSpec {
  const columns = kind.columns.map((c) => ({ from: c.from, person: event.payload[c.from]?.type === "person", ...columnOf(c.from, c.label, event.payload[c.from]) }));
  return {
    event: kind.event,
    spec: {
      label: kind.label,
      ...(kind.reference ? { reference: true } : {}),
      data: z.strictObject(Object.fromEntries(columns.map((c) => [c.from, c.schema]))),
      columns: columns.map((c) => c.column),
    },
    read: (e, name) =>
      Object.fromEntries(
        columns.map((c) => {
          if (c.from === RECORD_DOER) return [c.from, name(doerOf(e))];
          if (c.from === RECORD_END) return [c.from, e.tEnd ?? null];
          return [c.from, c.person ? name(e.payload[c.from]) : (e.payload[c.from] ?? null)];
        }),
      ) as EvidenceDraft["view"]["data"],
  };
}

const caches = { business: new WeakMap<CaseVocabulary, ReadonlyMap<string, RecordSpec>>(), public: new WeakMap<CaseVocabulary, ReadonlyMap<string, RecordSpec>>() };

/** The kinds of record a case declares that a business, or the public registers, keep. */
export function declaredKinds(vocabulary: CaseVocabulary, keptBy: "business" | "public"): ReadonlyMap<string, RecordSpec> {
  let out = caches[keptBy].get(vocabulary);
  if (!out) {
    const events = new Map(vocabulary.declared.eventTypes.map((e) => [e.name, e]));
    out = new Map([...vocabulary.recordKinds.values()].filter((d) => d.keptBy === keptBy).map((d) => [d.name, declaredRecord(d, events.get(d.event)!)]));
    caches[keptBy].set(vocabulary, out);
  }
  return out;
}
