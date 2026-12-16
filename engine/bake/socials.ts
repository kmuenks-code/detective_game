import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import { parseId } from "../model/ids";
import type { BackgroundSocial } from "../model/world-rules";
import { OWNED_BY } from "../subsystems/phone.vocab";
import { HANDLE, ON_PLATFORM, POPULARITY, PRIVACY, SHOWN_NAME, SOCIAL_PLATFORM } from "../subsystems/social.vocab";
import type { Rng } from "../rng/rng";
import type { Town } from "./town";

/**
 * Gives part of the town an account on each social platform, from the world rules
 * `background.social`. Like phones and bank accounts this covers everyone alike: that someone has
 * an account, or has none, says nothing about who matters.
 *
 * An account the case writes takes the place of the one its owner would have had there, and what
 * it leaves out (handle, shown name) is drawn.
 *
 * Handles work like phone numbers: every resident of the town has theirs, whether the case meets
 * them or not, so they have the same one in every case. Everyone else keeps clear of those.
 */

type Thing = Entity | Character;

export interface SocialsOut {
  accounts: Entity[];
  /** New account id → whose it is. */
  ownerOf: Map<string, string>;
}

const MAX_TRIES = 500;

export const platformOf = (account: Thing): string | undefined => account.links.find((l) => l.rel === ON_PLATFORM)?.to;
export const accountOwner = (account: Thing): string | undefined => account.links.find((l) => l.rel === OWNED_BY)?.to;

/** The id of the account someone is given on a platform. */
function accountIdOn(owner: string, platform: string): string {
  const p = parseId(owner)!;
  return `${p.namespace}:social.gen.${p.namespace.replace(/-/g, "_")}.${p.slug}.${parseId(platform)!.slug}`;
}

const letters = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");

/** A handle made from a name: "Ann Lee" → ann.lee, annl84, lee_ann... */
function handleFrom(name: string, rng: Rng): string {
  const words = name.split(/\s+/).map(letters).filter(Boolean);
  const [first, last] = [words[0] ?? "user", words.at(-1) ?? "user"];
  const base = rng.pick([`${first}.${last}`, `${first}${last}`, `${last}_${first}`, `${first}${last.slice(0, 1)}`, `${first.slice(0, 1)}${last}`]);
  const tail = rng.int(1, 99);
  return `${base}${rng.chance(0.6) || base.length < 3 ? String(tail).padStart(2, "0") : ""}`.slice(0, 30);
}

/** Fills in accounts, handles and shown names in `entities`, in place. */
export function assignSocials(town: Town, entities: Map<string, Thing>, background: ReadonlySet<string>, rules: BackgroundSocial | undefined): SocialsOut {
  const out: SocialsOut = { accounts: [], ownerOf: new Map() };
  if (!rules) return out;
  const platforms = [...entities.values()].filter((e) => e.kind === "source" && e.attrs["sourceType"] === SOCIAL_PLATFORM).sort((a, b) => (a.id < b.id ? -1 : 1));
  const [taken, authored] = [new Set<string>(), new Set<string>()];
  /** A handle nobody there has. */
  const free = (id: string, platform: string | undefined, name: string): string => {
    const rng = town.rngFor(id).fork(`handle:${id}`);
    let handle = handleFrom(name, rng);
    for (let i = 0; taken.has(`${platform}|${handle}`) && i < MAX_TRIES; i++) handle = `${handleFrom(name, rng).slice(0, 25)}${rng.int(100, 9999)}`;
    taken.add(`${platform}|${handle}`);
    return handle;
  };
  const filled = new Set<string>();
  const todo: { account: Entity; owner: string | undefined; made: boolean }[] = [];
  for (const e of entities.values()) {
    if (e.kind !== "social_account") continue;
    if (typeof e.attrs[HANDLE] === "string") authored.add(`${platformOf(e)}|${e.attrs[HANDLE]}`);
    filled.add(`${accountOwner(e)}|${platformOf(e)}`);
    todo.push({ account: e as Entity, owner: accountOwner(e), made: false });
  }
  // The whole town's handles. Where the case gave one away, that resident has another one there.
  const ofResident = new Map<string, string>();
  for (const { owner } of town.roster()) {
    for (const platform of platforms) {
      const id = accountIdOn(owner.id, platform.id);
      const handle = free(id, platform.id, owner.name);
      ofResident.set(id, authored.has(`${platform.id}|${handle}`) ? `${handle.slice(0, 28)}_1` : handle);
    }
  }
  for (const a of authored) taken.add(a);

  for (const id of [...entities.keys()].sort()) {
    const e = entities.get(id)!;
    if (e.kind !== "character" || (e as Character).profile.age < rules.minAge) continue;
    for (const platform of platforms) {
      const rng = town.rngFor(id).fork(`social:${id}:${platform.id}`);
      const [has, hidden] = [rng.chance(Number(platform.attrs[POPULARITY] ?? 0)), rng.chance(rules.private)];
      if (!has || filled.has(`${id}|${platform.id}`)) continue;
      const account = {
        id: accountIdOn(id, platform.id),
        kind: "social_account",
        attrs: { [PRIVACY]: hidden ? "private" : "public" },
        links: [{ rel: OWNED_BY, to: id }, { rel: ON_PLATFORM, to: platform.id }],
      } as unknown as Entity;
      todo.push({ account, owner: id, made: true });
    }
  }
  // Background people's first, so that the case's people change nobody else's handle.
  const ours = (x: { owner: string | undefined }) => x.owner === undefined || !background.has(x.owner);
  todo.sort((a, b) => Number(ours(a)) - Number(ours(b)) || (a.account.id < b.account.id ? -1 : 1));
  for (const { account, owner, made } of todo) {
    const rng = town.rngFor(account.id).fork(`shown:${account.id}`);
    const who = owner === undefined ? undefined : entities.get(owner);
    const name = who?.kind === "character" ? (who as Character).name : String(who?.attrs["name"] ?? "user");
    const words = name.split(/\s+/);
    const shown = rng.weighted([[name, 7], [words.length > 1 ? `${words[0]} ${words.at(-1)!.slice(0, 1)}.` : name, 2], [words[0]!, 1]] as const);
    const handle = typeof account.attrs[HANDLE] === "string" ? account.attrs[HANDLE] : (ofResident.get(account.id) ?? free(account.id, platformOf(account), name));
    const whole = { ...account, attrs: { [HANDLE]: handle, [SHOWN_NAME]: made ? shown : name, [PRIVACY]: "public", ...account.attrs } } as Entity;
    entities.set(whole.id, whole);
    if (!made) continue;
    out.accounts.push(whole);
    out.ownerOf.set(whole.id, owner!);
  }
  return out;
}
