import { describe, expect, it } from "vitest";
import { CharId, EntityId, Id, LocId, makeId, parseId } from "../engine/model/ids";

describe("ids", () => {
  it("parses well-formed ids", () => {
    expect(parseId("case-000:char.owner")).toEqual({ namespace: "case-000", kind: "char", slug: "owner" });
    expect(parseId("campaign:flag.suspect_charged")).toEqual({ namespace: "campaign", kind: "flag", slug: "suspect_charged" });
    expect(parseId("case-123:rule.stage.one")).toEqual({ namespace: "case-123", kind: "rule", slug: "stage.one" });
  });

  it.each([
    "char.owner", // no namespace
    "case-0:char.owner", // namespace needs 3 digits
    "Case-000:char.owner", // uppercase
    "case-000:person.owner", // unknown kind
    "case-000:char.", // empty slug
    "case-000:char.Owner", // uppercase slug
    "case-000:char.owner-1", // hyphen in slug
    "other:char.owner", // unknown namespace
    "",
  ])("rejects %j", (bad) => {
    expect(parseId(bad)).toBeNull();
    expect(Id.safeParse(bad).success).toBe(false);
  });

  it("kind-specific schemas accept only their kind", () => {
    expect(CharId.safeParse("case-000:char.owner").success).toBe(true);
    expect(CharId.safeParse("case-000:loc.bakery").success).toBe(false);
    expect(LocId.safeParse("case-000:loc.bakery").success).toBe(true);
  });

  it("EntityId accepts every entity kind and nothing else", () => {
    for (const id of ["case-000:char.a", "case-000:veh.a", "case-000:src.a", "campaign:org.a"]) {
      expect(EntityId.safeParse(id).success).toBe(true);
    }
    for (const id of ["case-000:evt.a", "case-000:fact.a", "case-000:ctr.a"]) {
      expect(EntityId.safeParse(id).success).toBe(false);
    }
  });

  it("makeId builds and validates", () => {
    expect(makeId("case-000", "veh", "van")).toBe("case-000:veh.van");
    expect(() => makeId("nope", "veh", "van")).toThrow();
  });
});
