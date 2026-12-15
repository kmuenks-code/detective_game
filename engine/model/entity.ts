import { z } from "zod";
import { Condition } from "./condition";
import { ENTITY_ID_KIND, ENTITY_KINDS, EntityId, LocId, Slug, SubsystemId, parseId } from "./ids";

export const EntityKind = z.enum(ENTITY_KINDS);
export type EntityKind = z.infer<typeof EntityKind>;

/** Free-form JSON attributes (make/model/color/plate, address, coverage, quality...). */
export const Attrs = z.record(z.string(), z.json());
export type Attrs = z.infer<typeof Attrs>;

/** A typed relationship to another entity: `owns`, `employs`, `sibling_of`, `located_at`... */
export const Link = z.strictObject({ rel: Slug, to: EntityId });
export type Link = z.infer<typeof Link>;

/** Records someone can release by consenting. */
export const ConsentAuthority = z.strictObject({
  subsystem: SubsystemId,
  sourceIds: z.array(EntityId).min(1),
  /**
   * People: all must hold before they agree (evidence means records shown to them). Until then they
   * refuse. Says nothing about their authority.
   */
  when: z.array(Condition).min(1).optional(),
});
export type ConsentAuthority = z.infer<typeof ConsentAuthority>;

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
    /** Organizations: the records the organization releases when the police ask it. It wants a court order for any other. */
    consentAuthority: z.array(ConsentAuthority).min(1).optional(),
  })
  .superRefine((e, ctx) => {
    checkIdMatchesKind(e.id, e.kind, ctx);
    if (!e.consentAuthority) return;
    const bad = (path: PropertyKey[], message: string) => ctx.addIssue({ code: "custom", path: ["consentAuthority", ...path], message, input: e.consentAuthority });
    if (e.kind !== "organization") bad([], "Only characters and organizations can consent to anything");
    e.consentAuthority.forEach((a, i) => {
      if (a.when) bad([i, "when"], "An organization answers a written request: `when` is for people");
    });
  });
export type Entity = z.infer<typeof Entity>;
