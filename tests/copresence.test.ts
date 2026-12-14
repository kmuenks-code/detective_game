import { describe, expect, it } from "vitest";
import { findCopresence, formatCopresence } from "../compiler/validate/copresence";
import { bakeRaw, fileData, toyRaw } from "./helpers";

const NS = "case-000";
const O = `${NS}:char.owner`;
const N = `${NS}:char.neighbor`;
const RIVER = `${NS}:loc.river_lot`;

function withEvents(...events: unknown[]) {
  const raw = toyRaw();
  fileData(raw, "truth/events.json").events.push(...events);
  return bakeRaw(raw);
}

describe("co-presence report", () => {
  it("case-000 has none", () => {
    expect(findCopresence(bakeRaw())).toEqual([]);
  });

  it("lists two characters at one place at overlapping times with no event between them", () => {
    const b = withEvents(
      { id: `${NS}:evt.owner_walks`, t: -2000, tEnd: -1900, type: "walk", actors: [O], location: RIVER, tags: ["background"] },
      { id: `${NS}:evt.neighbor_fishes`, t: -1950, tEnd: -1800, type: "fishing", actors: [N], location: RIVER, tags: ["background"] },
      { id: `${NS}:evt.neighbor_fishes_again`, t: -1920, tEnd: -1910, type: "fishing", actors: [N], location: RIVER, tags: ["background"] },
    );
    const notes = findCopresence(b);
    expect(notes).toEqual([
      { a: N, b: O, location: RIVER, from: -1950, to: -1900, eventA: `${NS}:evt.neighbor_fishes`, eventB: `${NS}:evt.owner_walks`, more: 1 },
    ]);
    expect(formatCopresence(b, notes)[0]).toMatch(/char\.neighbor and case-000:char\.owner are both at case-000:loc\.river_lot T-1d 08:30 to T-1d 07:40 .* with no event between them; 1 more time there/);
  });

  it("an event with both of them settles it", () => {
    const b = withEvents(
      { id: `${NS}:evt.owner_walks`, t: -2000, tEnd: -1900, type: "walk", actors: [O], location: RIVER, tags: ["background"] },
      { id: `${NS}:evt.neighbor_fishes`, t: -1950, tEnd: -1800, type: "fishing", actors: [N], location: RIVER, tags: ["background"] },
      { id: `${NS}:evt.they_chat`, t: -1930, tEnd: -1925, type: "conversation", actors: [O, N], location: RIVER, tags: ["background"] },
    );
    expect(findCopresence(b)).toEqual([]);
  });
});
