/**
 * Describing people: the words a camera, a witness or a form uses for height and build, and the
 * fields of a person page. Pure data and arithmetic, shared by the records that show descriptions
 * and the pages that collect them, so the same person is always described the same way.
 */

export const BUILDS = ["slight", "medium", "heavy"] as const;
export type Build = (typeof BUILDS)[number];
export type HeightBand = "short" | "average" | "tall";

/** Height as a camera or witness gives it. */
export function heightBand(cm: number): HeightBand {
  if (cm < 165) return "short";
  if (cm <= 180) return "average";
  return "tall";
}

/** Body mass index (kg/m²): `slight` is below `slightBelow`, `heavy` is `heavyFrom` and up. */
export const BUILD_LIMITS = { slightBelow: 21.5, heavyFrom: 27.5 } as const;

/** The build that fits a height and weight. A character's `build` must agree with it (checked at load). */
export function buildFor(heightCm: number, weightKg: number): Build {
  const bmi = (weightKg * 10000) / (heightCm * heightCm);
  if (bmi < BUILD_LIMITS.slightBelow) return "slight";
  return bmi >= BUILD_LIMITS.heavyFrom ? "heavy" : "medium";
}

/**
 * The fields a person page can have, in display order. Records say which they fill
 * (`EvidenceSpec.about`); a page shows a field when some subsystem the case uses can fill it. That
 * is decided per case, never per person, so the fields shown say nothing about anyone.
 */
export const PERSON_SECTIONS = [
  {
    id: "description",
    label: "Description",
    fields: [
      { id: "age", label: "Age" },
      { id: "height", label: "Height" },
      { id: "weight", label: "Weight" },
      { id: "build", label: "Build" },
      { id: "address", label: "Home address" },
      { id: "phones", label: "Phone numbers" },
    ],
  },
  {
    id: "life",
    label: "Work and relationships",
    fields: [
      { id: "job", label: "Job" },
      { id: "relationships", label: "Relationships" },
    ],
  },
  {
    id: "records",
    label: "Vehicles and police records",
    fields: [
      { id: "vehicles", label: "Vehicles" },
      { id: "offenses", label: "Criminal record" },
      { id: "warrants", label: "Warrants" },
      { id: "contacts", label: "Police contacts" },
      { id: "incidents", label: "Reports and calls to the police" },
    ],
  },
  {
    id: "public",
    label: "Public records in this name",
    fields: [
      { id: "properties", label: "Property" },
      { id: "businesses", label: "Businesses" },
      { id: "credentials", label: "Professional licenses" },
      { id: "court", label: "Court filings" },
    ],
  },
  {
    id: "checks",
    label: "Accounts, tickets and institutions",
    fields: [
      { id: "accounts", label: "Bank accounts" },
      { id: "tickets", label: "Tickets in this name" },
      { id: "socials", label: "Social accounts in this name" },
      { id: "institutions", label: "Hospitals, jails, shelters and morgues" },
    ],
  },
  {
    id: "said",
    label: "What they told you",
    fields: [{ id: "statements", label: "Statements" }],
  },
] as const;

export type PersonFieldId = (typeof PERSON_SECTIONS)[number]["fields"][number]["id"];
