import type { TimelineDraft, TimelineEntry, TimelineLane } from "../../engine/public";

/** An entry being written: new (no id) or an edit of an existing one. */
export interface Editing {
  id?: string;
  draft: TimelineDraft;
  /** Bumped for each new edit so the form starts fresh. */
  key: number;
}

export const LANE_LABELS: Record<TimelineLane, string> = {
  confirmed: "Confirmed",
  reported: "Reported",
  unverified: "Unverified",
  hypothesis: "Hypothesis",
};

/** An existing entry as a draft (everything but its id). */
export function draftOf(e: TimelineEntry): TimelineDraft {
  const { id: _id, ...rest } = e;
  void _id;
  return rest;
}

let counter = 0;
export function editing(draft: TimelineDraft, id?: string): Editing {
  return { draft, key: ++counter, ...(id !== undefined ? { id } : {}) };
}
