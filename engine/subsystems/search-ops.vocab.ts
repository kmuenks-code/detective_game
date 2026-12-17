import { z } from "zod";
import { Slug } from "../model/ids";
import { policeWork } from "./physical.vocab";
import type { Vocabulary } from "./vocab-types";

export const SEARCH_OPS = "search_ops";
export const TERRAIN = "terrain";
export const AREA_SEARCH = "area_search";

export const SEARCH_OPS_VOCABULARY: Vocabulary = {
  owner: SEARCH_OPS,
  attrs: [
    { name: TERRAIN, kinds: ["location"], schema: Slug, doc: "A stretch of country search units can be sent over: a terrain in world rules `search.chance`. Buildings in it are `part_of` it. A visit doesn't show what is in it; visiting the place it is `reached_by` shows that it is there." },
  ],
  eventTypes: {
    [AREA_SEARCH]: policeWork("Search units go over an area.", z.strictObject({ unit: Slug, hours: z.number().int().min(1) })),
  },
};
