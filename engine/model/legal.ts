import { z } from "zod";

/** Ways an action may be authorized (DESIGN §6.3), weakest first. */
export const AUTHORIZATION_KINDS = ["none", "consent", "subpoena", "warrant", "exigent"] as const;
export const AuthorizationKind = z.enum(AUTHORIZATION_KINDS);
export type AuthorizationKind = z.infer<typeof AuthorizationKind>;

/** How a piece of evidence was obtained. `improper` = true and usable as a lead, but can't support a finding. */
export const LegalBasis = z.enum([...AUTHORIZATION_KINDS, "improper"]);
export type LegalBasis = z.infer<typeof LegalBasis>;
