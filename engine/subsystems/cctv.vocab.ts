import { z } from "zod";
import type { Vocabulary } from "./vocab-types";

export const CCTV = "cctv";
export const CCTV_ATTR = { quality: "quality" } as const;

export const CCTV_VOCABULARY: Vocabulary = {
  owner: "cctv",
  attrs: [
    {
      name: CCTV_ATTR.quality,
      kinds: ["source"],
      sourceTypes: [CCTV],
      schema: z.number().min(0).max(1),
      doc: "Image quality, 0–1 (default: world rules cctv.defaultQuality). Decides whether plates, makes and faces can be read.",
    },
  ],
  sourceTypes: {
    [CCTV]: { doc: "A video camera: records the vehicles and people at the places it covers." },
  },
};
