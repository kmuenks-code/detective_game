import { z } from "zod";

/** How serious an offense is, and how its case ended. Used by police records and the background catalog. */
export const OffenseLevel = z.enum(["infraction", "misdemeanor", "felony"]);
export type OffenseLevel = z.infer<typeof OffenseLevel>;

export const OffenseDisposition = z.enum(["convicted", "fined", "dismissed", "acquitted", "pending"]);
export type OffenseDisposition = z.infer<typeof OffenseDisposition>;
