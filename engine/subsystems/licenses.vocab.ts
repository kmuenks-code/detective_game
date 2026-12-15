import { z } from "zod";
import type { Vocabulary } from "./vocab-types";

export const DRIVER_LICENSES = "driver_licenses";
export const LICENSE_REGISTRY = "license_registry";
export const LICENSE_ISSUED = "driver_license_issued";

export const LICENSES_VOCABULARY: Vocabulary = {
  owner: DRIVER_LICENSES,
  sourceTypes: {
    [LICENSE_REGISTRY]: {
      doc: "The driver's license registry: the source license records come from. A case that lists driver_licenses has exactly one (in the case or its setting).",
    },
  },
  eventTypes: {
    [LICENSE_ISSUED]: {
      presence: "remote",
      payload: z.strictObject({}),
      doc: "A driver's license is issued to its one actor. Derived at bake for every character old enough (world rules licenses.minAge) unless authored.",
    },
  },
};
