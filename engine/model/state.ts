import { z } from "zod";
import { ActId, CaseNamespace, CharId, CtrId, EntityId, EvId, FlagId, LocId, OutcomeId, RuleId, SchedId, SubsystemId } from "./ids";
import { EvidenceHidden, EvidenceView } from "./evidence";
import { Board } from "./board";
import { Finding } from "./finding";
import { InterviewMemory, InterviewRecord } from "./interview";
import { WorldEvent } from "./event";
import { AuthorizationKind, ImproperReason } from "./legal";
import { NotebookEntry, RecordMarks } from "./notebook";
import { SavedQuery } from "./query";
import { TimelineEntry } from "./timeline";
import { GameTime } from "./time";

/**
 * Two stores, never mixed (DESIGN §2.5):
 *   WorldRuntime: engine-owned, hidden from the UI.
 *   PlayerState:  what the player has and has done. Safe for the UI.
 * engine/runtime drives both (milestone 3).
 */

// ---------- World runtime (hidden) ----------

export const FiredRule = z.strictObject({ id: RuleId, at: GameTime });

/** Effects of a rule with a `delay`, waiting to land. */
export const PendingEffects = z.strictObject({
  rule: RuleId,
  /** The rule's firing count at the time it fired (1 = first firing). Used for repeatable event ids. */
  firing: z.number().int().min(1),
  firedAt: GameTime,
  dueAt: GameTime,
});
export type PendingEffects = z.infer<typeof PendingEffects>;

/** Edge-trigger bookkeeping per rule. */
export const RuleState = z.strictObject({
  count: z.number().int().min(0),
  /** False while the trigger stays true after a firing; a repeatable rule fires again only once re-armed. */
  armed: z.boolean(),
});
export type RuleState = z.infer<typeof RuleState>;

export const WorldRuntime = z.strictObject({
  counters: z.record(CtrId, z.number().int()),
  firedRules: z.array(FiredRule),
  ruleState: z.record(RuleId, RuleState),
  pendingEffects: z.array(PendingEffects),
  /** Scheduled changes already handled: fired, or skipped because `when` was false. */
  scheduleDone: z.record(SchedId, z.enum(["fired", "skipped"])),
  /** Reactive events appended to the log so far, in the order they were appended. */
  appendedEvents: z.array(WorldEvent),
  /**
   * Ordinary background events made when the player asked for records of them (generators/phone-life.ts).
   * Only past events, and only those some record derives from.
   */
  ordinaryEvents: z.array(WorldEvent).default([]),
  /** Current location of every entity that has one, after relocations. */
  entityLocations: z.record(EntityId, LocId),
  /** Net minutes each scheduled change has been moved by `shiftScheduled`. */
  scheduleShifts: z.record(SchedId, z.number().int()),
  /** Hidden provenance of every evidence item handed to the player. */
  evidenceProvenance: z.record(EvId, EvidenceHidden),
  /** Everyone the player has interviewed: their stance, what they were shown and what they told (milestone 7). */
  interviews: z.record(CharId, InterviewMemory).default({}),
  /** Requests whose claimed legal basis doesn't hold, by action log `seq` (milestone 8). */
  improperRequests: z.record(z.string(), ImproperReason).default({}),
});
export type WorldRuntime = z.infer<typeof WorldRuntime>;

// ---------- Player state (UI-safe) ----------

/** A span of game time the player asks about (e.g. hours of footage). `from` and `to` inclusive. */
export const TimeWindow = z
  .strictObject({ from: GameTime, to: GameTime })
  .refine((w) => w.to >= w.from, { message: "to must not be before from", path: ["to"] });
export type TimeWindow = z.infer<typeof TimeWindow>;

/** How an action turned out, as far as the player can tell. */
export const ActionResultCode = z.enum([
  /** Done (or, for records requests, filed: results arrive in the inbox). */
  "ok",
  /** On-site action: the target was no longer there when the player arrived. */
  "not_there",
  /** Interviews: the person couldn't be reached. Conditions (`actionTaken`) don't count it. */
  "unreachable",
  /** Interviews: the person wouldn't talk. */
  "refused",
]);
export type ActionResultCode = z.infer<typeof ActionResultCode>;

/** Query fields the player filled in (validated against the action's query schema). */
export const QueryValues = z.record(z.string(), z.json());
export type QueryValues = z.infer<typeof QueryValues>;

/**
 * Something about a request's results that isn't evidence, as a code the UI turns into text:
 * records that were overwritten before the request, a search too broad to answer, nothing found.
 */
export const ResultNote = z.discriminatedUnion("code", [
  z.strictObject({ code: z.literal("overwritten"), source: EntityId.optional(), from: GameTime, to: GameTime }),
  z.strictObject({ code: z.literal("too_many_matches"), count: z.number().int().min(0), limit: z.number().int().min(0) }),
  z.strictObject({ code: z.literal("no_records") }),
  /**
   * It was allowed; the records follow at `readyAt`, or came with the answer. `standing`: it was
   * leave to go and do something on site, which the player now has (`authorities`).
   */
  z.strictObject({ code: z.literal("granted"), by: z.enum(["court", "organization"]), readyAt: GameTime.optional(), standing: z.literal(true).optional() }),
  /**
   * The request wasn't allowed, and why, in procedural terms only: too few records cited that can
   * be grounds (`insufficient`), records that aren't about the target (`unconnected`), or an
   * organization that wants a court order (`declined`).
   */
  z.strictObject({ code: z.literal("denied"), by: z.enum(["court", "organization"]), reason: z.enum(["insufficient", "unconnected", "declined"]) }),
  /** A canvass: how many households and workplaces were tried, how many people answered, and how many had something to say. */
  z.strictObject({ code: z.literal("canvassed"), doors: z.number().int().min(0), answered: z.number().int().min(0), told: z.number().int().min(0) }),
  /** The account shows its posts only to people its owner has let in. */
  z.strictObject({ code: z.literal("private_account") }),
  /** A visit to a private place: the player saw it from outside. */
  z.strictObject({ code: z.literal("private_place") }),
  /** An entry or a search that turned up nobody and nothing. */
  z.strictObject({ code: z.literal("nothing_found") }),
  /** Search units went over an area and found nothing, which doesn't rule it out. */
  z.strictObject({ code: z.literal("search_empty") }),
  /** An arrest warrant was served, or the person couldn't be found. */
  z.strictObject({ code: z.literal("arrested") }),
  z.strictObject({ code: z.literal("not_located") }),
]);
export type ResultNote = z.infer<typeof ResultNote>;

export const ActionLogEntry = z.strictObject({
  seq: z.number().int().min(0),
  actionId: ActId,
  target: EntityId.optional(),
  /** The second thing, for an action that compares two. */
  against: EntityId.optional(),
  startedAt: GameTime,
  /** When the action completed. Conditions (`actionTaken`) count actions from this time. */
  at: GameTime,
  window: TimeWindow.optional(),
  query: QueryValues.optional(),
  authorization: AuthorizationKind.optional(),
  /** Evidence cited to justify the action (subpoenas, warrants). */
  citations: z.array(EvId).default([]),
  /** Who consented, or the organization asked to. */
  consentFrom: EntityId.optional(),
  result: ActionResultCode,
  /** A search that matched too much to show: it answered nothing. */
  tooBroad: z.literal(true).optional(),
  /** Only leave to do it was asked for: nothing was done yet. Conditions (`actionTaken`) don't count it. */
  filed: z.literal(true).optional(),
});
export type ActionLogEntry = z.infer<typeof ActionLogEntry>;

/** A record the player holds, with what they put on it: a flag, a note and tags (milestone 9). */
export const PlayerEvidenceEntry = z.strictObject({ item: EvidenceView, ...RecordMarks.shape });
export type PlayerEvidenceEntry = z.infer<typeof PlayerEvidenceEntry>;

/** Someone agreed, in an interview, to let the player have a source's records. */
export const ConsentGiven = z.strictObject({ from: CharId, source: EntityId, at: GameTime });
export type ConsentGiven = z.infer<typeof ConsentGiven>;

/**
 * Leave a court or an organization gave to do something on site (enter, search, collect). It stays
 * good: anything on site at that target, of the same subsystem, can be done under it.
 */
export const Authority = z.strictObject({
  subsystem: SubsystemId,
  target: EntityId,
  basis: AuthorizationKind,
  /** The organization, when it consented. */
  from: EntityId.optional(),
  at: GameTime,
  /** The `seq` of the request that got it. */
  seq: z.number().int().min(0),
});
export type Authority = z.infer<typeof Authority>;

/** A thing the police took, or someone or something they took a sample of, with the `seq` of the action that did. */
export const HeldItem = z.strictObject({ what: EntityId, seq: z.number().int().min(0) });
export type HeldItem = z.infer<typeof HeldItem>;

/** Someone under arrest. */
export const InCustody = z.strictObject({ who: CharId, at: GameTime });
export type InCustody = z.infer<typeof InCustody>;

/** Someone the player found in person. */
export const FoundPerson = z.strictObject({ who: CharId, at: GameTime });
export type FoundPerson = z.infer<typeof FoundPerson>;

export const PendingRequest = z.strictObject({
  /** The `seq` of the action log entry that filed it. */
  seq: z.number().int().min(0),
  /**
   * `authorization`: a court or an organization is deciding, and `readyAt` is when it answers.
   * `records`: allowed, and `readyAt` is when the results arrive.
   */
  stage: z.enum(["authorization", "records"]),
  actionId: ActId,
  target: EntityId.optional(),
  against: EntityId.optional(),
  window: TimeWindow.optional(),
  query: QueryValues.optional(),
  requestedAt: GameTime,
  readyAt: GameTime,
});
export type PendingRequest = z.infer<typeof PendingRequest>;

/** Something that arrived for the player. */
export const InboxItem = z.discriminatedUnion("kind", [
  /** The answer to a request, or its results. */
  z.strictObject({
    kind: z.literal("request"),
    /** The `seq` of the action that produced it. */
    seq: z.number().int().min(0),
    actionId: ActId,
    target: EntityId.optional(),
    at: GameTime,
    evidence: z.array(EvId),
    notes: z.array(ResultNote).default([]),
  }),
  /** Someone phoned the tip line. Every tip looks alike, whoever called and why. */
  z.strictObject({ kind: z.literal("tip"), at: GameTime, evidence: z.array(EvId) }),
]);
export type InboxItem = z.infer<typeof InboxItem>;
export type RequestItem = Extract<InboxItem, { kind: "request" }>;

/**
 * Set once the case is over. `by`: something happened (`event`), the clock ran out (`clock`) or the
 * player filed their report while it was open (`filed`). A report filed afterwards can still change
 * which ending it is, unless an event closed the case. `outcome` is absent if none matched.
 */
export const CaseEnd = z.strictObject({
  at: GameTime,
  outcome: OutcomeId.optional(),
  by: z.enum(["event", "clock", "filed"]),
});
export type CaseEnd = z.infer<typeof CaseEnd>;

export const PlayerState = z.strictObject({
  clock: GameTime,
  evidence: z.record(EvId, PlayerEvidenceEntry),
  /** Entities the player has learned exist (from the briefing, evidence or interviews). */
  knownEntities: z.array(EntityId),
  /** Where the player last saw each movable thing. On-site actions at a thing go there. */
  knownLocations: z.record(EntityId, LocId),
  /** Where the player is. Absent before their first trip if the case has no startLocation. */
  location: LocId.optional(),
  visited: z.array(LocId),
  pendingRequests: z.array(PendingRequest),
  inbox: z.array(InboxItem),
  ended: CaseEnd.optional(),
  /** Full history of actions, used by conditions and assessment. */
  log: z.array(ActionLogEntry),
  /** Evidence-browser filters the player saved (milestone 5). Workspace only: no game time, not in the log. */
  savedQueries: z.array(SavedQuery).default([]),
  /** The player's timeline (milestone 6). Workspace only, like saved filters. */
  timeline: z.array(TimelineEntry).default([]),
  /** The player's notes on people and things they know (milestone 6.5). Workspace only. */
  entityNotes: z.record(EntityId, z.string()).default({}),
  /** Every interview so far, in order. One without `endedAt` is still going on (milestone 7). */
  interviews: z.array(InterviewRecord).default([]),
  /** What people have agreed to let the player have, in the order they agreed (milestone 8). */
  consents: z.array(ConsentGiven).default([]),
  /** Leave given for things to do on site, in the order it came (milestone 8f). */
  authorities: z.array(Authority).default([]),
  /** Everyone the player has found in person by entering or searching a place. */
  found: z.array(FoundPerson).default([]),
  /** What the police hold: items collected, and the people and vehicles a reference sample was taken from. */
  held: z.array(HeldItem).default([]),
  custody: z.array(InCustody).default([]),
  /** The player's board and notebook (milestone 9). Workspace only. */
  board: Board.default({ nodes: [], edges: [] }),
  notebook: z.array(NotebookEntry).default([]),
  /** What the player concludes (milestone 10): theories, and the findings of the report. Fixed once it is filed. */
  findings: z.array(Finding).default([]),
  /** When the player filed the report. */
  filedAt: GameTime.optional(),
});
export type PlayerState = z.infer<typeof PlayerState>;

// ---------- Campaign context ----------

/** Passed into case loading from day one. Empty for a standalone case. */
export const CampaignContext = z.strictObject({
  flags: z.record(FlagId, z.boolean()).default({}),
});
export type CampaignContext = z.infer<typeof CampaignContext>;

export function emptyCampaignContext(): CampaignContext {
  return { flags: {} };
}

// ---------- Save file ----------

export const RngStateSchema = z.strictObject({
  seed: z.string(),
  s: z.tuple([z.number().int(), z.number().int(), z.number().int(), z.number().int()]),
});

export const SAVE_VERSION = 7;

/**
 * One case in progress. A campaign save (milestone 13) bundles these with flags and the archive.
 * Older versions are upgraded by `migrateSave` before parsing.
 */
export const CaseSave = z.strictObject({
  schemaVersion: z.literal(SAVE_VERSION),
  caseId: CaseNamespace,
  /** The case's fingerprint when the save was made (`caseFingerprint`); null if unknown (a migrated v1 save). */
  caseHash: z.string().nullable(),
  seed: z.string(),
  rng: RngStateSchema,
  world: WorldRuntime,
  player: PlayerState,
  campaign: CampaignContext,
});
export type CaseSave = z.infer<typeof CaseSave>;

/** Upgrades from each older version to the next. Fields new in a version get their defaults. */
const MIGRATIONS: Readonly<Record<number, (save: Record<string, unknown>) => Record<string, unknown>>> = {
  // v2 (milestone 6): adds caseHash (unknown for older saves) and the player's timeline (defaults to []).
  1: (s) => ({ ...s, schemaVersion: 2, caseHash: null }),
  // v3 (milestone 8a): requests have a stage; those filed before it were always allowed.
  2: (s) => {
    const player = s["player"] as { pendingRequests?: unknown } | undefined;
    const pending = Array.isArray(player?.pendingRequests) ? player.pendingRequests.map((r: object) => ({ ...r, stage: "records" })) : [];
    return { ...s, schemaVersion: 3, player: { ...player, pendingRequests: pending } };
  },
  // v4 (milestone 8e): tips arrive in the inbox too, so each item says what it is.
  3: (s) => {
    const player = s["player"] as { inbox?: unknown } | undefined;
    const inbox = Array.isArray(player?.inbox) ? player.inbox.map((i: object) => ({ kind: "request", ...i })) : [];
    return { ...s, schemaVersion: 4, player: { ...player, inbox } };
  },
  // v5 (milestone 8f): adds leave to act on site, people found, items held and arrests (all default to none).
  4: (s) => ({ ...s, schemaVersion: 5 }),
  // v6 (milestone 9): records are flagged instead of staged (nothing ever set a stage); adds the board and notebook.
  5: (s) => {
    const player = s["player"] as { evidence?: Record<string, Record<string, unknown>> } | undefined;
    const evidence = Object.fromEntries(
      Object.entries(player?.evidence ?? {}).map(([id, e]) => {
        const { stage: _stage, ...rest } = e;
        void _stage;
        return [id, rest];
      }),
    );
    return { ...s, schemaVersion: 6, player: { ...player, evidence } };
  },
  // v7 (milestone 10): adds findings and the report. People found have a time: the first search or entry that could have
  // found them isn't known, so the save's own clock stands in. An ended case says how it closed, and no longer holds the ending's name.
  6: (s) => {
    const player = s["player"] as { clock?: unknown; found?: unknown; ended?: Record<string, unknown> } | undefined;
    const found = Array.isArray(player?.found) ? player.found.map((who: unknown) => ({ who, at: player.clock })) : [];
    const { ended, ...rest } = player ?? {};
    const { label: _label, ...end } = ended ?? {};
    void _label;
    return { ...s, schemaVersion: 7, player: { ...rest, found, ...(ended ? { ended: { ...end, by: "event" } } : {}) } };
  },
};

/** Brings a save of any known version up to SAVE_VERSION. Anything else passes through for CaseSave to reject. */
export function migrateSave(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
  let s = raw as Record<string, unknown>;
  while (typeof s["schemaVersion"] === "number" && s["schemaVersion"] < SAVE_VERSION) {
    const up = MIGRATIONS[s["schemaVersion"]];
    if (!up) break;
    s = up(s);
  }
  return s;
}
