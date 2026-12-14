import { z } from "zod";
import { ENTITY_ID_KIND, ENTITY_KINDS, EntityId, LocId, Slug, parseId } from "./ids";

export const EntityKind = z.enum(ENTITY_KINDS);
export type EntityKind = z.infer<typeof EntityKind>;

/** Free-form JSON attributes (make/model/color/plate, address, coverage, quality...). */
export const Attrs = z.record(z.string(), z.json());
export type Attrs = z.infer<typeof Attrs>;

/** A typed relationship to another entity: `owns`, `employs`, `sibling_of`, `located_at`... */
export const Link = z.strictObject({ rel: Slug, to: EntityId });
export type Link = z.infer<typeof Link>;

/** Fields shared by every entity, characters included. */
export const entityBaseShape = {
  attrs: Attrs.default({}),
  links: z.array(Link).default([]),
  /**
   * Where a movable entity (vehicle, object, person) is at T0. After T0 it changes only through
   * world events (scheduled or reactive relocations). Conditions test it with `entityAt`.
   */
  initialLocation: LocId.optional(),
};

/** Checks that an entity's id kind matches its declared kind (`veh.` for vehicles, ...). */
export function checkIdMatchesKind(id: string, kind: EntityKind, ctx: z.RefinementCtx): void {
  const parsed = parseId(id);
  const expected = ENTITY_ID_KIND[kind];
  if (parsed && parsed.kind !== expected) {
    ctx.addIssue({
      code: "custom",
      message: `An entity of kind "${kind}" needs an id of kind "${expected}" (got "${parsed.kind}")`,
      path: ["id"],
      input: id,
    });
  }
}

/** Any non-character entity. Characters have their own, richer schema (character.ts). */
export const Entity = z
  .strictObject({
    id: EntityId,
    kind: EntityKind.exclude(["character"]),
    ...entityBaseShape,
  })
  .superRefine((e, ctx) => checkIdMatchesKind(e.id, e.kind, ctx));
export type Entity = z.infer<typeof Entity>;
