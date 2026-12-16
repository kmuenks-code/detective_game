import type { BakedCase } from "../../engine/bake/bake";
import { holderOf } from "../../engine/bake/accounts";
import { caseTimeFormatter } from "../../engine/model/calendar";
import { placementsOf, type Placement } from "../../engine/model/event-types";
import { parseId } from "../../engine/model/ids";
import { makeTravelTime } from "../../engine/model/travel";
import { CARD_TRANSACTION } from "../../engine/subsystems/financial.vocab";
import { findingAt, type Finding } from "./types";

/**
 * Who was at the till? A card payment in person is made by whoever the event lists. If it lists
 * nobody, it reads as the holder's own, so the holder must have been able to be there: a charge
 * that gives someone an alibi, or breaks one, should never do so by accident. Someone else using
 * the card is fine, and the event then says who.
 */
export function checkAccounts(b: BakedCase): Finding[] {
  const charges = b.events.filter((e) => e.type === CARD_TRANSACTION && e.location !== undefined && !b.generatedBy.has(e.id) && !e.id.includes(":evt.gen.") && !e.actors.some((a) => parseId(a)?.kind === "char"));
  if (charges.length === 0) return [];
  const travel = makeTravelTime(b.travel, b.worldRules.travel.defaultMinutes);
  const at = caseTimeFormatter(b.manifest);
  const placed = new Map<string, Placement[]>();
  for (const e of b.events) for (const p of placementsOf(b.vocabulary, e)) placed.set(p.entity, [...(placed.get(p.entity) ?? []), p]);
  return charges.flatMap((e) => {
    const account = b.entities.get(e.actors.find((a) => parseId(a)?.kind === "acct")!);
    const holder = account && holderOf(account);
    const clash = holder === undefined ? undefined : (placed.get(holder) ?? []).find((p) => p.location !== e.location && (e.t < p.t ? p.t - e.t : e.t - p.tEnd) < travel(p.location, e.location!));
    if (!clash) return [];
    return [findingAt(b, "accounts", e.id, `${holder} can't have paid at ${e.location} at ${at(e.t)}: they are at ${clash.location} at ${at(clash.t)} (${clash.eventId}). If someone else used the card, list them as an actor`)];
  });
}
