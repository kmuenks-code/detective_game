/** The fixed words of the public registers (subsystems/public-records.ts and world rules). */
export const TRANSFERS = ["sale", "inheritance", "gift", "transfer"] as const;
export const BUSINESS_FORMS = ["sole_proprietorship", "partnership", "llc", "corporation", "nonprofit"] as const;
export const BUSINESS_STATUS = ["active", "dissolved"] as const;
export const LICENSE_STATES = ["active", "inactive", "expired", "suspended", "revoked"] as const;
export const COURT_KINDS = ["small_claims", "civil", "eviction", "divorce", "protective_order", "probate", "bankruptcy"] as const;
