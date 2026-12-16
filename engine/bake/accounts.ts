import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { BackgroundSpending } from "../model/world-rules";
import { ACCOUNT_TYPE, BALANCE, ENDING, HELD_BY, type AccountType } from "../subsystems/financial.vocab";
import type { Rng } from "../rng/rng";
import { accountIdOf, type Town } from "./town";

/**
 * Gives every adult a checking account, savings and perhaps a credit card, and every organization a
 * business account, from the world rules `background.spending`. Like phones (phones.ts), this covers
 * everyone alike: an account on file says nothing about who matters.
 *
 * What the case writes comes first. An authored account takes the place of the one of its type its
 * holder would have had, and whatever it leaves out (`ending`, `balance`) is drawn.
 *
 * What residents have is the town's, so they have it in every case. Endings aren't unique, as they
 * aren't in life, but none of the case's own accounts shares one with another account here.
 */

export interface AccountsOut {
  accounts: Entity[];
  /** New account id → whose it is. */
  holderOf: Map<string, string>;
}

const MAX_TRIES = 500;

/** A number of dollars and cents between two, both included. */
export const cents = (rng: Rng, [from, to]: readonly [number, number]): number => rng.int(Math.round(from * 100), Math.round(to * 100)) / 100;

export const holderOf = (account: Entity | Character): string | undefined => account.links.find((l) => l.rel === HELD_BY)?.to;

/** Someone's checking account: the one the case wrote, or the one they are given. */
export function checkingOf(entities: ReadonlyMap<string, Entity | Character>, person: string): string {
  for (const e of entities.values()) if (e.kind === "account" && e.attrs[ACCOUNT_TYPE] === "checking" && holderOf(e) === person) return e.id;
  return accountIdOf(person, "checking");
}

/** Fills in accounts, endings and balances in `entities`, in place. */
export function assignAccounts(town: Town, entities: Map<string, Entity | Character>, background: ReadonlySet<string>, rules: BackgroundSpending | undefined): AccountsOut {
  const out: AccountsOut = { accounts: [], holderOf: new Map() };
  if (!rules) return out;
  const taken = new Set<string>();
  const filled = new Set<string>();
  for (const e of entities.values()) {
    if (e.kind !== "account") continue;
    if (typeof e.attrs[ENDING] === "string") taken.add(e.attrs[ENDING]);
    filled.add(`${holderOf(e)}|${String(e.attrs[ACCOUNT_TYPE])}`);
  }

  const todo: { id: string; type: AccountType; holder: string | undefined; made?: Entity }[] = [];
  for (const id of [...entities.keys()].sort()) {
    const e = entities.get(id)!;
    if (e.kind === "account") todo.push({ id, type: e.attrs[ACCOUNT_TYPE] as AccountType, holder: holderOf(e) });
    const org = e.kind === "organization";
    if (!org && !(e.kind === "character" && (e as Character).profile.age >= rules.minAge)) continue;
    const card = town.rngFor(id).fork(`credit:${id}`).chance(rules.creditCards);
    for (const type of org ? (["business"] as const) : (["checking", "savings", "credit_card"] as const)) {
      if (filled.has(`${id}|${type}`) || (type === "credit_card" && !card)) continue;
      const accountId = accountIdOf(id, type);
      todo.push({ id: accountId, type, holder: id, made: { id: accountId, kind: "account", attrs: { [ACCOUNT_TYPE]: type }, links: [{ rel: HELD_BY, to: id }] } as unknown as Entity });
    }
  }
  // Background people's first, as the town has them; then the case's, which keep clear of those.
  const ours = (x: { holder: string | undefined }) => x.holder === undefined || !background.has(x.holder);
  todo.sort((a, b) => Number(ours(a)) - Number(ours(b)) || (a.id < b.id ? -1 : 1));
  for (const x of todo) {
    const rng = town.rngFor(x.id).fork(`account:${x.id}`);
    const balance = cents(rng, rules.balances[x.type]);
    const digits = () => String(rng.int(0, 9999)).padStart(4, "0");
    let ending = digits();
    for (let i = 0; ours(x) && taken.has(ending) && i < MAX_TRIES; i++) ending = digits();
    const e = x.made ?? (entities.get(x.id) as Entity);
    const whole = { ...e, attrs: { [ENDING]: ending, [BALANCE]: x.type === "credit_card" ? -balance : balance, ...e.attrs } } as Entity;
    taken.add(String(whole.attrs[ENDING]));
    entities.set(x.id, whole);
    if (!x.made) continue;
    out.accounts.push(whole);
    out.holderOf.set(x.id, x.holder!);
  }
  return out;
}
