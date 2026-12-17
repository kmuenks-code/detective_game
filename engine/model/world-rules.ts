import { z } from "zod";
import { PAYMENTS, PICKUPS } from "./pharmacy";
import { Slug, SubsystemId } from "./ids";
import { AssessmentRules } from "./finding";
import { InterviewRules } from "./interview";
import { AuthorizationKind } from "./legal";
import { BUSINESS_FORMS, COURT_KINDS } from "./public-record";
import { OffenseDisposition, OffenseLevel } from "./offense";
import { ClockTime, Duration, GameTime } from "./time";

/** Per-case noise budget (DESIGN §6.0). Defaults come from world rules; the manifest may override. */
export const NoiseSettings = z.strictObject({
  witnessInaccuracies: z.number().int().min(0).optional(),
  deliberateLies: z.number().int().min(0).optional(),
  redHerrings: z.number().int().min(0).optional(),
  maliciousTips: z.number().int().min(0).optional(),
  /** Relative background volume per subsystem (1 = world default). */
  backgroundVolume: z.record(SubsystemId, z.number().min(0)).optional(),
});
export type NoiseSettings = z.infer<typeof NoiseSettings>;

export const JustificationThreshold = z.strictObject({
  /** Minimum evidence items the player must cite. */
  minCitations: z.number().int().min(0),
});

const Weighted = z.strictObject({ value: Slug, weight: z.number().min(0) });

/** 24 hourly rates (events per hour), index 0 = 00:00–00:59. */
const HourlyRates = z.array(z.number().min(0)).length(24, "Give exactly 24 hourly values (00:00 to 23:00)");

export const TrafficProfile = z.strictObject({
  /** Vehicles per hour on Monday to Friday. */
  weekday: HourlyRates,
  /** Vehicles per hour on Saturday and Sunday. Defaults to `weekday`. */
  weekend: HourlyRates.optional(),
});
export type TrafficProfile = z.infer<typeof TrafficProfile>;

/**
 * A class of background vehicles in the town's fleet. Each vehicle in the class has `weight`
 * (relative chance of being the one that passes). A few heavy "regulars" and many light
 * occasional vehicles give realistic recurrence.
 */
export const FleetClass = z.strictObject({
  count: z.number().int().min(1),
  weight: z.number().positive(),
});

export const BackgroundVehicles = z.strictObject({
  bodyTypes: z.array(Weighted).min(1),
  colors: z.array(Weighted).min(1),
  /** `L` = letter A–Z, `D` = digit 0–9, anything else is literal. E.g. `LLL-DDDD`. */
  platePattern: z.string().regex(/^[A-Z0-9 -]*[LD][A-Z0-9 LD-]*$/, 'Expected a pattern like "LLL-DDDD" (L = letter, D = digit)'),
  fleet: z.array(FleetClass).min(1),
  /** A background vehicle doesn't pass the same place twice within this many minutes. */
  minRepassMinutes: Duration.default(15),
});
export type BackgroundVehicles = z.infer<typeof BackgroundVehicles>;

const WeightedName = z.strictObject({ value: z.string().min(1), weight: z.number().min(0) });

/** Name catalog for background people (the owners of background vehicles). A setting may override it. */
export const BackgroundNames = z.strictObject({
  first: z.array(WeightedName).min(1),
  last: z.array(WeightedName).min(1),
});
export type BackgroundNames = z.infer<typeof BackgroundNames>;

/**
 * What people look like and where they live, for every character whose description isn't authored
 * (background people, and any authored character who lacks one). Without it nobody is filled in.
 */
export const BackgroundPeople = z.strictObject({
  /** Height ranges in cm, both ends included. */
  heightCm: z
    .array(z.strictObject({ from: z.number().int().min(50), to: z.number().int().max(250), weight: z.number().min(0) }).refine((b) => b.to >= b.from, { message: "to must not be below from", path: ["to"] }))
    .min(1),
  /** Relative share of each build. */
  builds: z.strictObject({ slight: z.number().min(0), medium: z.number().min(0), heavy: z.number().min(0) }),
  /** Street names for home addresses. */
  streets: z.array(z.string().min(1)).min(1),
});
export type BackgroundPeople = z.infer<typeof BackgroundPeople>;

/** Old offenses of background people, so that having a record says little by itself. */
export const BackgroundOffenses = z.strictObject({
  /** Share of background people with one. */
  share: z.number().min(0).max(1),
  /** How many years back they can go (never before the person was 18). */
  maxYearsAgo: z.number().int().min(1),
  catalog: z.array(z.strictObject({ charge: z.string().min(1), level: OffenseLevel, disposition: OffenseDisposition, weight: z.number().min(0) })).min(1),
});
export type BackgroundOffenses = z.infer<typeof BackgroundOffenses>;

/** What people ordinarily call the police about, and get parking tickets for (the `police_activity` generator). */
export const BackgroundPolice = z.strictObject({
  /** Share of callers who don't give a name. */
  anonymous: z.number().min(0).max(1),
  calls: z
    .array(
      z.strictObject({
        nature: z.string().trim().min(1),
        outcomes: z.array(z.string().trim().min(1)).min(1),
        weight: z.number().min(0),
        /** The offense a report is taken for, and how often a call leads to one. */
        report: z.strictObject({ offense: z.string().trim().min(1), share: z.number().min(0).max(1) }).optional(),
      }),
    )
    .min(1),
  tickets: z.array(z.strictObject({ violation: z.string().trim().min(1), fine: z.number().min(0), weight: z.number().min(0) })).min(1),
});
export type BackgroundPolice = z.infer<typeof BackgroundPolice>;

/** How long ago, in years: from the first to the second. */
const YearsAgo = z.tuple([z.number().min(0), z.number().min(0)]).refine(([from, to]) => to >= from, { message: "The second number must not be below the first" });

/** What the public registers have on people and businesses a case says nothing about (subsystems/public-records.ts). */
export const BackgroundPublicRecords = z.strictObject({
  /** Share of people this old or older who own their home. */
  homes: z.strictObject({ share: z.number().min(0).max(1), minAge: z.number().int().min(18), bought: YearsAgo, price: z.tuple([z.number().min(1), z.number().min(1)]) }),
  businesses: z.strictObject({
    forms: z.array(z.strictObject({ value: z.enum(BUSINESS_FORMS), weight: z.number().min(0) })).min(1),
    /** Companies that take legal mail for others, and the share of businesses that use one. */
    agents: z.array(z.string().trim().min(1)).min(1),
    withAgent: z.number().min(0).max(1),
    registered: YearsAgo,
  }),
  /** Roles on a work schedule that take a license, and the profession on it. */
  licensedRoles: z.record(z.string().trim().min(1), z.string().trim().min(1)).default({}),
  /** Old court cases of a share of background people. */
  court: z.strictObject({
    share: z.number().min(0).max(1),
    maxYearsAgo: z.number().int().min(1),
    catalog: z
      .array(
        z.strictObject({
          kind: z.enum(COURT_KINDS),
          about: z.string().trim().min(1).optional(),
          outcomes: z.array(z.string().trim().min(1)).min(1),
          /** Who filed it: the person (the default), or the other side. */
          filed: z.enum(["person", "other"]).default("person"),
          /** The other side: somebody from the name catalog, one of these, or nobody. */
          other: z.union([z.enum(["someone", "nobody"]), z.array(z.string().trim().min(1)).min(1)]),
          weight: z.number().min(0),
        }).refine((c) => c.filed === "person" || c.other !== "nobody", { message: "Somebody has to file it", path: ["other"] }),
      )
      .min(1),
  }),
});
export type BackgroundPublicRecords = z.infer<typeof BackgroundPublicRecords>;

/** What an ordinary prescription looks like (the `dispensing` generator). */
export const BackgroundDispensing = z.strictObject({
  drugs: z.array(z.strictObject({ drug: z.string().trim().min(1), quantities: z.array(z.number().int().min(1)).min(1), weight: z.number().min(0) })).min(1),
  payments: z.array(z.strictObject({ value: z.enum(PAYMENTS), weight: z.number().min(0) })).min(1),
  pickups: z.array(z.strictObject({ value: z.enum(PICKUPS), weight: z.number().min(0) })).min(1),
});
export type BackgroundDispensing = z.infer<typeof BackgroundDispensing>;

/** Phones and what people do with them all day (bake/phones.ts, generators/phone-life.ts). */
export const BackgroundPhones = z.strictObject({
  /** People this old or older have a phone. */
  minAge: z.number().int().min(0),
  /** `D` = a digit, anything else is literal. E.g. `555-DDDD`. */
  numberPattern: z.string().regex(/^[0-9-]*D[0-9D-]*$/, 'Expected a pattern like "555-DDDD" (D = digit)'),
  /** Numbers no background person or business is given, so that cases can author them. E.g. `555-01DD`. */
  reserved: z.string().regex(/^[0-9-]*D[0-9D-]*$/, 'Expected a pattern like "555-01DD" (D = digit)').optional(),
  /** The people someone keeps in touch with, closest first: average texts and calls a day between the two. */
  contacts: z.array(z.strictObject({ texts: z.number().min(0), calls: z.number().min(0) })).min(1),
  /** Calls on a business's line: how many people call it, and how often each does. */
  business: z.strictObject({ customers: z.number().int().min(0), calls: z.number().min(0) }),
  /** Share of calls nobody picks up. */
  missed: z.number().min(0).max(1),
  /** Share of people with a job somewhere, when the case doesn't say. */
  employed: z.number().min(0).max(1),
  /** Chance of an outing on a day off, and of an errand after work. */
  outings: z.strictObject({ dayOff: z.number().min(0).max(1), evening: z.number().min(0).max(1) }),
  /** Wording of ordinary texts. */
  texts: z.array(z.string().trim().min(1)).min(1),
});
export type BackgroundPhones = z.infer<typeof BackgroundPhones>;

/** The least and most something costs, in dollars. */
const AmountRange = z.tuple([z.number().min(0), z.number().min(0)]).refine(([from, to]) => to >= from, { message: "The second amount must not be below the first" });
const Label = z.string().trim().min(1);

/** Accounts, and what ordinarily goes in and out of them (bake/accounts.ts, generators/spending.ts). */
export const BackgroundSpending = z.strictObject({
  /** People this old or older have accounts. */
  minAge: z.number().int().min(0),
  /** Share of people with a credit card, and of their purchases made with it. */
  creditCards: z.number().min(0).max(1),
  onCredit: z.number().min(0).max(1),
  /** Balances at T0. A credit card's is what is owed. */
  balances: z.strictObject({ checking: AmountRange, savings: AmountRange, credit_card: AmountRange, business: AmountRange }),
  /** What people buy in person, by what the shop `sells`: times a week, when they pass one while it is open. */
  shops: z.record(
    Slug,
    z.strictObject({ perWeek: z.number().min(0).max(7), amount: AmountRange, open: ClockTime, close: ClockTime }).refine((s) => s.close > s.open, { message: "close must be after open", path: ["close"] }),
  ),
  online: z.strictObject({ perWeek: z.number().min(0).max(7), merchants: z.array(z.strictObject({ name: Label, amount: AmountRange, weight: z.number().min(0) })).min(1) }),
  /** Every two weeks, for people with a job. `label` is who it comes from when the case doesn't say. */
  pay: z.strictObject({ label: Label, amount: AmountRange }),
  /** Every 30 days, for older people without one. */
  pension: z.strictObject({ label: Label, amount: AmountRange, fromAge: z.number().int().min(0) }),
  /** Paid by themselves every 30 days, each by a share of people. */
  bills: z.array(z.strictObject({ payee: Label, amount: AmountRange, share: z.number().min(0).max(1) })).default([]),
  /** A business's account: card takings on weekdays, cash paid in once a week, and its bills. */
  business: z.strictObject({
    takingsLabel: Label,
    takings: AmountRange,
    cash: AmountRange,
    bills: z.array(z.strictObject({ payee: Label, amount: AmountRange, everyDays: z.number().int().min(1) })).default([]),
  }),
});
export type BackgroundSpending = z.infer<typeof BackgroundSpending>;

const Lines = z.array(z.string().trim().min(1)).min(1);

/** Reports every `{word}` in catalog texts that isn't one of the allowed ones. */
function checkWords(lines: readonly string[], allowed: readonly string[], path: readonly string[], ctx: z.core.$RefinementCtx): void {
  lines.forEach((text, i) => {
    for (const m of text.matchAll(/\{([^{}]*)\}/g)) {
      if (!allowed.includes(m[1]!)) ctx.addIssue({ code: "custom", path: [...path, i], message: `"${m[0]}" means nothing here: use ${allowed.map((a) => `{${a}}`).join(", ")}`, input: text });
    }
  });
}

/** What people with nothing to do with it tell the tip line (the `tip_line` generator). */
export const BackgroundTips = z
  .strictObject({
    /** Share of callers who don't give a name. */
    anonymous: z.number().min(0).max(1),
    /** Share of calls that describe a car that went by, when one fits. */
    seen: z.number().min(0).max(1),
    /**
     * About a person, and about a vehicle. `{about}` is who or what is being looked for; in `seen`,
     * `{vehicle}`, `{place}`, `{day}` and `{time}` are a background car that really passed. Neither
     * may say that they saw whoever is missing: nothing would bear it out.
     */
    person: z.strictObject({ vague: Lines, seen: Lines }),
    vehicle: z.strictObject({ vague: Lines, seen: Lines }),
  })
  .superRefine((r, ctx) => {
    for (const about of ["person", "vehicle"] as const) {
      for (const kind of ["vague", "seen"] as const) {
        checkWords(r[about][kind], kind === "seen" ? ["about", "vehicle", "place", "day", "time"] : ["about"], [about, kind], ctx);
      }
    }
  });
export type BackgroundTips = z.infer<typeof BackgroundTips>;

/** Who is on social media and what they post on ordinary days (the `social_life` generator). */
export const BackgroundSocial = z.strictObject({
  /** Younger people have no account. */
  minAge: z.number().int().min(0),
  /** Share of accounts that show their posts to connections only. */
  private: z.number().min(0).max(1),
  /** Share of the people who ordinarily call each other that are connected, where both have an account. */
  connected: z.number().min(0).max(1),
  /** Posts a day of the busiest accounts. Most post far less. */
  postsPerDay: z.number().min(0),
  /** Share of a public account's posts that only its connections see. */
  closePosts: z.number().min(0).max(1),
  /**
   * Anyone can come to post any of these, at any time in the last years, a case's own people too. So
   * none says anything about who they are, what they have or do, the season, or a crime.
   */
  texts: Lines,
  /** Share of posts that are a photo, and what those show. */
  photos: z.strictObject({ share: z.number().min(0).max(1), of: Lines }),
});
export type BackgroundSocial = z.infer<typeof BackgroundSocial>;

/** What ordinary neighbors say at a canvass. */
export const BackgroundCanvass = z
  .strictObject({
    /** Share of them who saw a car go by, if one did. */
    seen: z.number().min(0).max(1),
    /** Their words: `{vehicle}`, `{place}`, `{day}` and `{time}` are a background car that really passed. */
    lines: Lines,
  })
  .superRefine((r, ctx) => checkWords(r.lines, ["vehicle", "place", "day", "time"], ["lines"], ctx));
export type BackgroundCanvass = z.infer<typeof BackgroundCanvass>;

/** Campaign defaults for background generators (DESIGN §4: background data is world events too). */
export const BackgroundRules = z.strictObject({
  vehicles: BackgroundVehicles.optional(),
  /** With names, every background vehicle gets a named owner, so registration lookups return people. */
  names: BackgroundNames.optional(),
  people: BackgroundPeople.optional(),
  offenses: BackgroundOffenses.optional(),
  police: BackgroundPolice.optional(),
  publicRecords: BackgroundPublicRecords.optional(),
  dispensing: BackgroundDispensing.optional(),
  phones: BackgroundPhones.optional(),
  spending: BackgroundSpending.optional(),
  tips: BackgroundTips.optional(),
  canvass: BackgroundCanvass.optional(),
  social: BackgroundSocial.optional(),
  trafficProfiles: z.record(Slug, TrafficProfile).default({}),
});
export type BackgroundRules = z.infer<typeof BackgroundRules>;

/**
 * What camera image quality (0–1) is enough for what. A camera's `quality` attribute (default
 * `defaultQuality`) is compared with these: a full plate needs `plateFullMin`, a partial one
 * `platePartialMin`; below that the plate can't be read.
 */
export const CctvRules = z
  .strictObject({
    defaultQuality: z.number().min(0).max(1),
    plateFullMin: z.number().min(0).max(1),
    platePartialMin: z.number().min(0).max(1),
    makeMinQuality: z.number().min(0).max(1),
    /** A face is clear enough to recognize someone the player knows. */
    identifyMinQuality: z.number().min(0).max(1),
    /** Sightings of one subject at one place this close together (minutes) are one record. */
    mergeWithinMinutes: z.number().int().min(0).default(5),
  })
  .refine((c) => c.platePartialMin < c.plateFullMin, { message: "platePartialMin must be below plateFullMin", path: ["platePartialMin"] });
export type CctvRules = z.infer<typeof CctvRules>;

export const RegistrationRules = z.strictObject({
  /** A lookup matching more vehicles than this returns none: narrow the search. */
  maxResults: z.number().int().min(1),
  /** When a registration began, for vehicles without `registeredSince` (game time, usually long before T0; in a setting with `asOf`, the town's count from that). */
  defaultSince: GameTime,
});
export type RegistrationRules = z.infer<typeof RegistrationRules>;

export const LicenseRules = z.strictObject({
  /** Characters this old or older have a driver's license. */
  minAge: z.number().int().min(0),
  /** When licenses were issued, unless the case authors one (game time, long before T0; the town's count from `asOf`). */
  issuedAt: GameTime,
  /** A search by name matching more people than this returns none: narrow the search. */
  maxResults: z.number().int().min(1).default(10),
});
export type LicenseRules = z.infer<typeof LicenseRules>;

export const PublicRecordRules = z.strictObject({
  /** A search matching more records than this returns none: narrow the search. */
  maxResults: z.number().int().min(1),
});
export type PublicRecordRules = z.infer<typeof PublicRecordRules>;

export const PhoneRules = z.strictObject({
  /** A number lookup matching more phones than this returns none: narrow the search. */
  maxResults: z.number().int().min(1),
  /** A tower dump with more rows than this returns none: narrow the window. */
  maxDump: z.number().int().min(1),
  /** When numbers were assigned (game time, long before T0; the town's count from `asOf`). */
  since: GameTime,
});
export type PhoneRules = z.infer<typeof PhoneRules>;

export const SocialRules = z.strictObject({
  /** A search with more results than this lists none of them. */
  maxAccounts: z.number().int().min(1),
  maxPosts: z.number().int().min(1),
  /** When every account was opened. */
  since: GameTime,
});
export type SocialRules = z.infer<typeof SocialRules>;

export const TipRules = z.strictObject({
  /** How long a public appeal keeps people calling, in minutes. A second one starts the time again. */
  appealMinutes: Duration,
  /** How many times as many ordinary calls come in meanwhile. */
  appealTimes: z.number().min(1),
});
export type TipRules = z.infer<typeof TipRules>;

/**
 * Campaign-level rules of the world (DESIGN §11.2): the same action costs and behaves the same
 * from case to case, so players can learn heuristics. Cases override only with an in-world reason.
 * Keys of the record sections are source-type / request-type slugs (e.g. `cctv`, `phone_records`).
 */
const ByUnit = z.record(Slug, z.number().min(0).max(1));

/** Search operations: units sent over a stretch of country for some hours. */
export const SearchRules = z.strictObject({
  /** Kinds of unit, and how many of each can be out at once. */
  units: z.record(Slug, z.number().int().min(1)),
  /** How long a unit can be sent out for. */
  hours: z.array(z.number().int().min(1)).min(1),
  /** Terrain → unit → the chance per hour to find a thing that is there. */
  chance: z.record(Slug, ByUnit),
  /** Weather → unit → what the chance is multiplied by (default 1; 0 is a unit that can't go out in it). */
  weather: z.record(Slug, ByUnit).default({}),
  /** A building someone was at within this long looks used lately. */
  recentMinutes: Duration,
});
export type SearchRules = z.infer<typeof SearchRules>;

export const WorldRules = z.strictObject({
  schemaVersion: z.literal(1),
  /** Free text: provenance, status of the values. */
  notes: z.string().optional(),
  /** How long each source type keeps records, in minutes. */
  retention: z.record(Slug, Duration).default({}),
  /** How long each kind of records request takes to come back, in minutes. */
  requestTimes: z.record(Slug, Duration).default({}),
  /** Player time each kind of action takes, in minutes (standard actions point here with `{ "rule": key }`). */
  actionTimes: z.record(Slug, Duration).default({}),
  legal: z.strictObject({
    justification: z.partialRecord(AuthorizationKind, JustificationThreshold).default({}),
  }),
  travel: z.strictObject({
    /** Used when a case's distance table has no entry for a pair of locations. */
    defaultMinutes: Duration,
  }),
  /** Typical reliability of each source type, 0–1. */
  reliability: z.record(Slug, z.number().min(0).max(1)).default({}),
  /**
   * How the UI words a record's reliability (DESIGN §5: shown in qualitative form): a record gets
   * the label of the highest band whose `min` it reaches. Empty: no wording.
   */
  reliabilityBands: z.array(z.strictObject({ min: z.number().min(0).max(1), label: z.string().trim().min(1) })).default([]),
  noise: NoiseSettings.default({}),
  background: BackgroundRules.default({ trafficProfiles: {} }),
  cctv: CctvRules.default({ defaultQuality: 0.7, plateFullMin: 0.8, platePartialMin: 0.5, makeMinQuality: 0.75, identifyMinQuality: 0.75, mergeWithinMinutes: 5 }),
  registration: RegistrationRules.default({ maxResults: 25, defaultSince: -525600 }),
  licenses: LicenseRules.default({ minAge: 16, issuedAt: -525600, maxResults: 10 }),
  publicRecords: PublicRecordRules.default({ maxResults: 25 }),
  phones: PhoneRules.default({ maxResults: 10, maxDump: 3000, since: -525600 }),
  social: SocialRules.default({ maxAccounts: 12, maxPosts: 40, since: -1051200 }),
  tips: TipRules.default({ appealMinutes: 2880, appealTimes: 3 }),
  search: SearchRules.default({ units: { ground_team: 1 }, hours: [4], chance: {}, weather: {}, recentMinutes: 10080 }),
  /** Standard questions, stance and generic lines. Needed by any case that uses interviews. */
  interviews: InterviewRules.optional(),
  /** The sentences of a report, the proof they take, and what any debrief may say. */
  assessment: AssessmentRules.optional(),
});
export type WorldRules = z.infer<typeof WorldRules>;

/**
 * A case-specific deviation from world rules. `rule` is a dot path into WorldRules
 * (e.g. `retention.cctv`). `reason` is required and must be an in-world explanation.
 */
export const RuleOverride = z.strictObject({
  rule: z.string().regex(/^[a-zA-Z_]+(\.[a-zA-Z0-9_]+)+$/, 'Expected a dot path like "retention.cctv"'),
  value: z.json(),
  reason: z.string().trim().min(1, "Every override needs an in-world reason"),
});
export type RuleOverride = z.infer<typeof RuleOverride>;

/** World-rule noise defaults with a case's noise settings on top (per subsystem for backgroundVolume). */
export function effectiveNoise(base: NoiseSettings, override: NoiseSettings): NoiseSettings {
  const out: NoiseSettings = { ...base, ...override };
  if (base.backgroundVolume || override.backgroundVolume) {
    out.backgroundVolume = { ...base.backgroundVolume, ...override.backgroundVolume };
  }
  return out;
}
