import { z } from "zod";

/** Grades of findings and of a whole report (DESIGN §6.7). Apart from finding.ts because conditions refer to them. */

/** How a filed report turned out as a whole. */
export const OVERALL_GRADES = ["well_supported", "unproven", "luck", "partly", "not_borne_out", "nothing"] as const;
export type OverallGrade = (typeof OVERALL_GRADES)[number];

export const FINDING_GRADES = ["supported", "unsupported"] as const;
export type FindingGrade = (typeof FINDING_GRADES)[number];

/** Why a finding isn't supported. Hidden: only hint conditions and endings read it. */
export const UNSUPPORTED_REASONS = [
  /** Not what happened. */
  "wrong",
  /** It clears someone the case says nothing about. */
  "untracked",
  /** Right, but nothing was cited. */
  "uncited",
  /** Right, but nothing cited shows it. */
  "unrelated",
  /** Right, and what was cited would show it if it had been obtained properly. */
  "improper",
  /** Right, with some proof, but less than this sentence takes. */
  "too_few",
  /** Right, but what was cited only points to it, and too few kinds of record do. */
  "only_points",
  /** Right, with only what people said to show for something that takes more. */
  "testimony_only",
] as const;
export const UnsupportedReason = z.enum(UNSUPPORTED_REASONS);
export type UnsupportedReason = z.infer<typeof UnsupportedReason>;
