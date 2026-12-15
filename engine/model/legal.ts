import { z } from "zod";

/** Ways an action may be authorized (DESIGN §6.3), weakest first. */
export const AUTHORIZATION_KINDS = ["none", "consent", "subpoena", "warrant", "exigent"] as const;
export const AuthorizationKind = z.enum(AUTHORIZATION_KINDS);
export type AuthorizationKind = z.infer<typeof AuthorizationKind>;

/**
 * How a piece of evidence was obtained, as conditions see it (`legalBasisIn`). `improper`: true and
 * usable as a lead, but it can't support a finding. The player's copy of a record never says so; it
 * shows the basis they claimed and who consented, and they can judge that for themselves.
 */
export const LegalBasis = z.enum([...AUTHORIZATION_KINDS, "improper"]);
export type LegalBasis = z.infer<typeof LegalBasis>;

/** Why a basis was improper (hidden). */
export const ImproperReason = z.enum([
  /** The person who consented had no authority over it. */
  "no_authority",
  /** An emergency was claimed that the facts don't bear out. */
  "unjustified_exigent",
]);
export type ImproperReason = z.infer<typeof ImproperReason>;

/** A source's `attrs.release`: whether its keeper hands records to the police without being asked for consent. */
export const RELEASE = ["open", "consent"] as const;
export type Release = (typeof RELEASE)[number];
export const RELEASE_ATTR = "release";

/** World-rules `requestTimes` keys: how long a court, or an organization asked for its consent, takes to answer. */
export const DECISION_TIMES = { subpoena: "subpoena", warrant: "warrant", organization: "organization_consent" } as const;
