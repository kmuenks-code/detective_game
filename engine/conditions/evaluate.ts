import type { ActionMatch, Condition, EvidenceMatch, ImproperMatch, ReportedMatch, RequestNoteMatch } from "../model/condition";
import type { ActId, CharId, CtrId, EntityId, EvtId, FactId, FlagId, LocId, RuleId } from "../model/ids";
import type { StanceAxis } from "../model/stance";
import type { GameTime } from "../model/time";

/**
 * Everything the evaluator needs to know about the current game. The runtime (milestone 3)
 * implements this over WorldRuntime + PlayerState + the event log; tests use a fake.
 *
 * History methods return the times at which something happened, up to and including `now()`.
 * An empty list means it hasn't happened (yet).
 */
export interface ConditionContext {
  now(): GameTime;
  hasEvidenceMatching(match: EvidenceMatch): boolean;
  knowsEntity(id: EntityId): boolean;
  visited(id: LocId): boolean;
  counter(id: CtrId): number;
  eventTimes(id: EvtId): readonly GameTime[];
  ruleFiredTimes(id: RuleId): readonly GameTime[];
  /** Times the action was taken; if `target` is given, only against that target. */
  actionTimes(id: ActId, target?: EntityId): readonly GameTime[];
  entityLocation(id: EntityId): LocId | undefined;
  campaignFlag(id: FlagId): boolean;
  stance(id: CharId, axis: StanceAxis): number;
  /** When the player found this person, if they did (a list of one). */
  foundTimes(id: CharId): readonly GameTime[];
  inCustody(id: CharId): boolean;
  /** The filed report states this fact with enough to show it. */
  established(id: FactId): boolean;
  /** How many findings in the filed report match. */
  reported(match: ReportedMatch): number;
  /** How many records held were obtained improperly. */
  improper(match: ImproperMatch): number;
  /** How many requests came back with a note like this. */
  requestNotes(match: RequestNoteMatch): number;
}

export interface HistoryWindow {
  before?: GameTime | undefined;
  after?: GameTime | undefined;
  withinLast?: number | undefined;
  minCount?: number | undefined;
}

/** `before` is exclusive, `after` inclusive, `withinLast` means [now − n, now], `minCount` defaults to 1. */
export function countInWindow(times: readonly GameTime[], w: HistoryWindow, now: GameTime): boolean {
  let n = 0;
  for (const t of times) {
    if (w.before !== undefined && !(t < w.before)) continue;
    if (w.after !== undefined && !(t >= w.after)) continue;
    if (w.withinLast !== undefined && t < now - w.withinLast) continue;
    n++;
  }
  return n >= (w.minCount ?? 1);
}

/** Evaluates a parsed condition. Pure: no side effects, no randomness. */
export function evaluate(cond: Condition, ctx: ConditionContext): boolean {
  if ("all" in cond) return cond.all.every((c) => evaluate(c, ctx));
  if ("any" in cond) return cond.any.some((c) => evaluate(c, ctx));
  if ("not" in cond) return !evaluate(cond.not, ctx);

  if ("hasEvidenceMatching" in cond) return ctx.hasEvidenceMatching(cond.hasEvidenceMatching);
  if ("knowsEntity" in cond) return ctx.knowsEntity(cond.knowsEntity);
  if ("visited" in cond) return ctx.visited(cond.visited);
  if ("timeBefore" in cond) return ctx.now() < cond.timeBefore;
  if ("timeAfter" in cond) return ctx.now() >= cond.timeAfter;
  if ("counterAtLeast" in cond) {
    const [id, n] = cond.counterAtLeast;
    return ctx.counter(id) >= n;
  }
  if ("counterBelow" in cond) {
    const [id, n] = cond.counterBelow;
    return ctx.counter(id) < n;
  }
  if ("eventOccurred" in cond) {
    const v = cond.eventOccurred;
    return typeof v === "string" ? ctx.eventTimes(v).length > 0 : countInWindow(ctx.eventTimes(v.id), v, ctx.now());
  }
  if ("ruleFired" in cond) {
    const v = cond.ruleFired;
    return typeof v === "string" ? ctx.ruleFiredTimes(v).length > 0 : countInWindow(ctx.ruleFiredTimes(v.id), v, ctx.now());
  }
  if ("actionTaken" in cond) {
    const v: ActId | ActionMatch = cond.actionTaken;
    if (typeof v === "string") return ctx.actionTimes(v).length > 0;
    return countInWindow(ctx.actionTimes(v.id, v.target), v, ctx.now());
  }
  if ("entityAt" in cond) {
    const [entity, loc] = cond.entityAt;
    return ctx.entityLocation(entity) === loc;
  }
  if ("campaignFlag" in cond) return ctx.campaignFlag(cond.campaignFlag);

  if ("stance" in cond) {
    const { character, axis, atLeast, below } = cond.stance;
    const v = ctx.stance(character, axis);
    return (atLeast === undefined || v >= atLeast) && (below === undefined || v < below);
  }
  if ("personFound" in cond) {
    const v = cond.personFound;
    return typeof v === "string" ? ctx.foundTimes(v).length > 0 : countInWindow(ctx.foundTimes(v.id), v, ctx.now());
  }
  if ("inCustody" in cond) return ctx.inCustody(cond.inCustody);
  if ("established" in cond) return ctx.established(cond.established);
  if ("reported" in cond) return ctx.reported(cond.reported) >= (cond.reported.minCount ?? 1);
  if ("improper" in cond) return ctx.improper(cond.improper) >= (cond.improper.minCount ?? 1);
  if ("requestNote" in cond) return ctx.requestNotes(cond.requestNote) >= (cond.requestNote.minCount ?? 1);

  return assertNever(cond);
}

function assertNever(x: never): never {
  throw new Error(`Unhandled condition: ${JSON.stringify(x)}`);
}
