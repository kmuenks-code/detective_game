import { z } from "zod";

/**
 * US plate-issuing jurisdictions: the 50 states and DC, by USPS code. Real-world reference data
 * (like units), not case content.
 */
export const US_STATES = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS",
  "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC",
  "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
] as const;

export const UsState = z.enum(US_STATES, { error: "A plate state is a USPS state code, e.g. OH" });
export type UsState = z.infer<typeof UsState>;

/**
 * Where the place's plates come from. `home` is the state a vehicle's plate is from unless it says
 * otherwise; `outOfState` is the share of background traffic with plates from elsewhere, and the
 * relative weights of those states. Set on a setting, or on a case that has no setting.
 */
export const PlatesConfig = z.strictObject({
  home: UsState,
  outOfState: z
    .strictObject({
      share: z.number().min(0).max(1),
      states: z.partialRecord(UsState, z.number().positive()),
    })
    .refine((o) => o.share === 0 || Object.keys(o.states).length > 0, { message: "Name at least one state for out-of-state plates", path: ["states"] })
    .optional(),
});
export type PlatesConfig = z.infer<typeof PlatesConfig>;
