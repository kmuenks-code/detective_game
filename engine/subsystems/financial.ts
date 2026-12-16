import { z } from "zod";
import { holderOf } from "../bake/accounts";
import { StoryLog } from "../generators/phone-life";
import { Spending } from "../generators/spending";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import { parseId, type EntityId, type EvtId, type LocId, type SubsystemId } from "../model/ids";
import { GameTime } from "../model/time";
import type { EvidenceDraft, Resolver } from "../runtime/resolvers";
import { checkOneSource, cmpStr, coveredLocations, relevanceOf, requestProblems, retainedWindow, sourceOfType } from "./common";
import {
  ACCOUNT_OPENED,
  ACCOUNT_TYPE,
  ACCOUNT_TYPES,
  BALANCE,
  BANK,
  CARD_TRANSACTION,
  CASH_DEPOSIT,
  ENDING,
  FINANCIAL,
  FINANCIAL_VOCABULARY,
  SELLS,
  TRANSFER,
} from "./financial.vocab";
import { TICKETING, TICKET_PURCHASE } from "./travel.vocab";
import type { BakeEventsContext, SubsystemDef } from "./types";

/**
 * Bank records (DESIGN §6.2): all the accounts of one person or business, from one request.
 *
 * - A statement per account: what it is, its balance, and when its holder last did something with
 *   it. An account nobody touches shows here and nowhere else.
 * - Everything that went in or out in the window asked for. A charge says which account was used and
 *   where, not who was holding the card.
 *
 * What the story doesn't write is made here when asked for (generators/spending.ts).
 */

const KINDS = ["card", "card_by_phone", "card_online", "cash_deposit", "atm_deposit", "transfer", "automatic"] as const;
type Kind = (typeof KINDS)[number];

export const Account = z.strictObject({
  holder: z.string(),
  account: z.string(),
  type: z.enum(ACCOUNT_TYPES),
  balance: z.number(),
  asOf: GameTime,
  lastUsed: GameTime.nullable(),
});
export const Transaction = z.strictObject({ holder: z.string(), account: z.string(), kind: z.enum(KINDS), party: z.string().nullable(), amount: z.number(), memo: z.string().nullable() });

/** How far back a statement looks for the last time an account was used. */
const LAST_USED_DAYS = 90;
const DAY = 1440;

type Thing = Entity | Character;

/** The account an event is on the records of: an actor, or the one that paid for a ticket. */
function accountIn(e: WorldEvent): string | undefined {
  if (e.type === TICKET_PURCHASE) return typeof e.payload["account"] === "string" ? e.payload["account"] : undefined;
  return [CARD_TRANSACTION, CASH_DEPOSIT, TRANSFER].includes(e.type) ? e.actors.find((a) => parseId(a)?.kind === "acct") : undefined;
}

/** What the bank writes down about an event: the other side, and the amount as it changes the balance. */
function lineOf(e: WorldEvent, entities: ReadonlyMap<string, Thing>): { kind: Kind; party: string | null; amount: number; memo: string | null; place: string | undefined } {
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  const memo = text(e.payload["memo"]);
  const amount = Number(e.payload["amount"]);
  if (e.type === CASH_DEPOSIT) return { kind: e.payload["method"] === "atm" ? "atm_deposit" : "cash_deposit", party: null, amount, memo: null, place: undefined };
  if (e.type === TRANSFER) return { kind: e.payload["automatic"] === true ? "automatic" : "transfer", party: text(e.payload["other"]), amount: e.payload["direction"] === "in" ? amount : -amount, memo, place: undefined };
  if (e.type === TICKET_PURCHASE) {
    const office = [...entities.values()].find((s) => s.kind === "source" && s.attrs["sourceType"] === TICKETING && coveredLocations(s).has(e.location!));
    const seller = office?.links.find((l) => l.rel === "owned_by")?.to ?? text(office?.attrs["name"]);
    const counter = e.actors.length > 0;
    return { kind: counter ? "card" : "card_online", party: seller ?? null, amount: -Number(e.payload["price"]), memo: text(e.payload["route"]), place: counter ? e.location : undefined };
  }
  const channel = e.payload["channel"];
  return { kind: channel === "phone" ? "card_by_phone" : channel === "online" ? "card_online" : "card", party: text(e.payload["merchant"]), amount: -amount, memo, place: e.location };
}

const accountsOf = (entities: Iterable<Thing>, holder: string): Thing[] =>
  [...entities]
    .filter((e) => e.kind === "account" && holderOf(e) === holder)
    .sort((a, b) => ACCOUNT_TYPES.indexOf(a.attrs[ACCOUNT_TYPE] as never) - ACCOUNT_TYPES.indexOf(b.attrs[ACCOUNT_TYPE] as never) || cmpStr(a.id, b.id));

const inOrder = (a: WorldEvent, b: WorldEvent) => a.t - b.t || cmpStr(a.id, b.id);

const financialRecords: Resolver = (input, world) => {
  const holder = input.target;
  const bank = sourceOfType(world.baked.entities.values(), BANK);
  if (!holder || !bank || !input.window) return { evidence: [], reveals: [] };
  const accounts = accountsOf(world.baked.entities.values(), holder.id);
  if (accounts.length === 0) return { evidence: [], reveals: [bank.id as EntityId], notes: [{ code: "no_records" }] };

  const at = input.requestedAt;
  const retention = world.retentionOf(bank);
  const kept = retainedWindow(bank, { from: input.window.from, to: Math.min(input.window.to, at) }, retention === undefined ? undefined : at - retention);
  const since = Math.min(kept.from, 0, at - LAST_USED_DAYS * DAY);
  const all = world.events();
  const ordinary = Spending.of(world.baked).of(holder.id, since, at, new StoryLog(world.baked, all));
  const ids = new Set(accounts.map((a) => a.id as string));
  const moves = [...all.filter((e) => e.t <= at && ids.has(accountIn(e) ?? "")), ...ordinary].sort(inOrder);
  const opened = new Map(all.filter((e) => e.type === ACCOUNT_OPENED).map((e) => [e.actors[0] as string, e]));

  const entities = world.baked.entities;
  const reliability = world.baked.worldRules.reliability[FINANCIAL] ?? 0.99;
  const base = { category: FINANCIAL as SubsystemId, source: bank.id as EntityId, reliability };
  const evidence: EvidenceDraft[] = [];
  const reveals = new Set<string>([bank.id, holder.id]);
  const used = new Set<string>();

  for (const a of accounts) {
    reveals.add(a.id);
    const own = moves.filter((e) => accountIn(e) === a.id);
    const last = own.filter((e) => e.t >= at - LAST_USED_DAYS * DAY && lineOf(e, entities).kind !== "automatic").at(-1);
    // The balance on file is the one at T0.
    const since0 = own.filter((e) => e.t >= 0).reduce((sum, e) => sum + lineOf(e, entities).amount, 0);
    const from = [opened.get(a.id), last].filter((e): e is WorldEvent => e !== undefined);
    if (last) used.add(last.id);
    evidence.push({
      view: {
        ...base,
        subtype: "account",
        characters: holder.kind === "character" ? ([holder.id] as never[]) : [],
        locations: [],
        data: { holder: holder.id, account: String(a.attrs[ENDING]), type: a.attrs[ACCOUNT_TYPE]!, balance: Math.round((Number(a.attrs[BALANCE]) + since0) * 100) / 100, asOf: at, lastUsed: last?.t ?? null },
      },
      derivedFrom: from.map((e) => e.id as EvtId),
      relevance: relevanceOf(from),
      identifies: [holder.id, a.id] as EntityId[],
      // That it was used that day is all it says: what for is on the transaction.
      supports: [],
    });
  }

  for (const e of moves) {
    if (e.t < kept.from || e.t > kept.to) continue;
    const line = lineOf(e, entities);
    const party = line.party !== null && entities.has(line.party) ? line.party : undefined;
    const account = accountIn(e)!;
    if (party) reveals.add(party);
    // A statement says who was paid and where they are, so a shop that was only phoned can still be found.
    const office = party && entities.get(party)!.links.find((l) => l.rel === "located_at")?.to;
    if (office) reveals.add(office);
    used.add(e.id);
    evidence.push({
      view: {
        ...base,
        subtype: "transaction",
        eventTime: e.t,
        characters: [],
        locations: line.place === undefined ? [] : [line.place as LocId],
        data: { holder: holder.id, account: String(entities.get(account)!.attrs[ENDING]), kind: line.kind, party: line.party, amount: line.amount, memo: line.memo },
      },
      derivedFrom: [e.id as EvtId],
      relevance: relevanceOf([e]),
      identifies: [holder.id, account, ...(party ? [party] : [])] as EntityId[],
    });
  }
  return { evidence, reveals: [...reveals].sort() as EntityId[], notes: kept.note ? [kept.note] : [], background: ordinary.filter((e) => used.has(e.id)) };
};

/** One per account: whose it is. */
function bakeOpened(ctx: BakeEventsContext): { events: WorldEvent[]; origin: Map<string, string> } {
  const events: WorldEvent[] = [];
  const origin = new Map<string, string>();
  for (const a of [...ctx.entities.values()].filter((e) => e.kind === "account").sort((x, y) => cmpStr(x.id, y.id))) {
    const holder = holderOf(a);
    if (holder === undefined) continue;
    const p = parseId(a.id)!;
    const id = `${ctx.namespace}:evt.gen.account.${p.namespace.replace(/-/g, "_")}.${p.slug}` as EvtId;
    events.push({ id, t: ctx.town.timeFor(a.id, ctx.rules.phones.since), type: ACCOUNT_OPENED, actors: [a.id, holder] as EntityId[], payload: {}, tags: ["background"], facts: [], conveys: [] });
    origin.set(id, a.id);
  }
  return { events, origin };
}

export const FINANCIAL_SUBSYSTEM: SubsystemDef = {
  id: FINANCIAL,
  label: "Bank records",
  desk: "business",
  vocabulary: FINANCIAL_VOCABULARY,
  resolvers: { financial_records: financialRecords },
  bakeEvents: bakeOpened,
  evidence: {
    account: {
      label: "Bank account",
      data: Account,
      columns: [
        { key: "holder", label: "In the name of", format: "entity" },
        { key: "account", label: "Account", format: "account" },
        { key: "type", label: "Type", format: "enum" },
        { key: "balance", label: "Balance", format: "money" },
        { key: "asOf", label: "As of", format: "time" },
        { key: "lastUsed", label: `Last used (past ${LAST_USED_DAYS} days)`, format: "time" },
      ],
      about: [{ subject: "holder", fields: { accounts: { columns: ["type", "account", "balance"] } } }],
    },
    transaction: {
      label: "Bank transaction",
      data: Transaction,
      columns: [
        { key: "holder", label: "In the name of", format: "entity" },
        { key: "account", label: "Account", format: "account" },
        { key: "kind", label: "Kind", format: "enum" },
        { key: "party", label: "Paid to or by", format: "entity" },
        { key: "amount", label: "Amount", format: "money" },
        { key: "memo", label: "Memo", format: "text" },
      ],
    },
  },
  checkEntity(e, rules, err) {
    if (e.kind === "account") {
      if (e.attrs[ACCOUNT_TYPE] === undefined) err(["attrs"], `An account needs attrs.${ACCOUNT_TYPE}: ${ACCOUNT_TYPES.join(", ")}`);
      if (holderOf(e) === undefined) err(["links"], `An account needs a "held_by" link to whoever it belongs to`);
    }
    const shops = rules.background.spending?.shops;
    const sells = e.attrs[SELLS];
    if (e.kind === "organization" && typeof sells === "string" && shops && !shops[sells]) err(["attrs", SELLS], `World rules background.spending.shops has no "${sells}" (they have: ${Object.keys(shops).join(", ")})`);
  },
  checkCase(entities, _rules, err) {
    checkOneSource(entities, BANK, "bank", err);
    const held = new Map<string, string>();
    for (const e of entities) {
      if (e.kind !== "account") continue;
      const slot = `${holderOf(e)}|${String(e.attrs[ACCOUNT_TYPE])}`;
      const other = held.get(slot);
      if (other) err(e.id, ["attrs", ACCOUNT_TYPE], `${holderOf(e)} already has an account of this type (${other}): ordinary spending would leave the second one alone`);
      else held.set(slot, e.id);
    }
  },
  checkProvenance(i) {
    const bank = i.baked.entities.get(i.view.source);
    if (bank?.attrs["sourceType"] !== BANK) return [`${i.view.source} is not a bank`];
    const of = (account: string | undefined) => (account === undefined ? undefined : holderOf(i.baked.entities.get(account)!));
    const wrong = i.events.filter((e) => of(e.type === ACCOUNT_OPENED ? e.actors[0] : accountIn(e)) !== i.request?.target).map((e) => `${e.id} (${e.type}) is not on an account of ${i.request?.target}`);
    return i.view.subtype === "account" ? wrong : [...wrong, ...requestProblems(i, bank)];
  },
};
