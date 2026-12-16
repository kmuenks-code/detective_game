import type { LoadedCase } from "../load/case-package";
import { minutesBetween } from "../model/calendar";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import { isGeneratedId, parseId } from "../model/ids";
import type { PlatesConfig } from "../model/plates";
import type { GameTime } from "../model/time";
import type { BackgroundNames, BackgroundPhones, WorldRules } from "../model/world-rules";
import { Rng } from "../rng/rng";
import { PHONE_NUMBER } from "../subsystems/phone.vocab";
import { REGISTERED_TO, VEHICLE_ATTR } from "../subsystems/vehicles.vocab";

/**
 * The town a case is set in: everyone who lives there, what they drive, their plates and phone
 * numbers, as a fixed function of the town's seed. Cases in the same setting share it, so a person
 * met in one is the same person in the next, with the same car, number and address. A case without
 * a setting is a town of its own, with the case's seed and ids.
 *
 * - Residents are the background fleet of the world rules (`background.vehicles.fleet`), one slot
 *   each. A case's world holds only the residents it meets; the rest exist on paper, so that nobody
 *   else is given their plate or number.
 * - The case's seed decides who passes where and when, and who knows whom. The town's decides what
 *   its people and things *are*: everything with an id in the town's namespace (`rngFor`).
 * - Ages and old records count from the setting's `asOf` date, so people get older between cases
 *   and a record keeps its date.
 *
 * Authored plates and numbers win: a resident who would have had one gets another (`clashes`).
 */

export class TownError extends Error {}

export interface Resident {
  /** The vehicle and, when the world rules have names, its owner, as the case's world holds them. */
  vehicle: Entity;
  owner: Character | undefined;
}

/** An authored plate or number that the town had given to a resident. */
export interface TownClash {
  authored: string;
  attr: string;
  value: string;
  resident: string;
}

/** What a town is made from: a loaded or baked case. The plates and numbers of its authored entities are taken. */
export type TownSource = Pick<LoadedCase, "manifest" | "setting" | "plates" | "worldRules"> & { entities: ReadonlyMap<string, Entity | Character> };

const MAX_TRIES = 1000;
const YOUNGEST = 18;
const OLDEST = 86;
const YEAR = 365;
const DAY = 1440;

const pad = (n: number, width: number) => String(n).padStart(width, "0");

/** A plate is unique within its issuing state. */
export const plateKey = (state: string, plate: string) => `${state} ${plate}`;

/** `D` is a digit, `L` a letter; anything else is literal. */
function fill(pattern: string, rng: Rng): string {
  let out = "";
  for (const ch of pattern) {
    if (ch === "L") out += String.fromCharCode(65 + rng.int(0, 25));
    else if (ch === "D") out += String(rng.int(0, 9));
    else out += ch;
  }
  return out;
}

export function drawName(names: BackgroundNames, rng: Rng): string {
  const first = rng.weighted(names.first.map((n) => [n.value, n.weight] as const));
  return `${first} ${rng.weighted(names.last.map((n) => [n.value, n.weight] as const))}`;
}

/** Someone with no part in the story. What they look like is filled in at bake like anyone's (people.ts). */
export function backgroundPerson(id: string, name: string, age: number): Character {
  return {
    id,
    kind: "character",
    name,
    attrs: {},
    links: [],
    profile: { age, personality: [], routine: [] },
    motivations: [],
    secrets: [],
    caseRole: "bystander",
    knowledge: [],
    consentAuthority: [],
  } as unknown as Character;
}

/** The id of a person's or business's phone, when nobody authored one. */
export function phoneIdOf(ownerId: string): string {
  const p = parseId(ownerId)!;
  return `${p.namespace}:phone.gen.${p.namespace.replace(/-/g, "_")}.${p.slug}`;
}

/** The id of the account of a type someone is given at bake, when nobody authored one (accounts.ts). */
export function accountIdOf(holderId: string, type: string): string {
  const p = parseId(holderId)!;
  return `${p.namespace}:acct.gen.${p.namespace.replace(/-/g, "_")}.${p.slug}.${type}`;
}

export class Town {
  /** Ids in this namespace are the town's: `campaign` in a setting, the case's own without one. */
  readonly namespace: string;
  /** When the town's ages and records count from, relative to T0 (never after it). */
  readonly asOf: GameTime;
  private readonly rng: Rng;
  private readonly caseRng: Rng;
  private readonly rules: WorldRules;
  private readonly plates: PlatesConfig | undefined;
  private readonly authored: readonly (Entity | Character)[];
  private everyone: Resident[] | undefined;
  private numbers: Map<string, string> | undefined;
  private readonly found: TownClash[] = [];

  constructor(c: TownSource, seed: string) {
    this.namespace = c.setting ? "campaign" : c.manifest.id;
    this.caseRng = new Rng(seed);
    this.rng = c.setting ? new Rng(c.setting.seed ?? c.setting.id) : this.caseRng;
    this.asOf = c.setting?.asOf !== undefined && c.manifest.t0Calendar !== undefined ? minutesBetween(c.manifest.t0Calendar, `${c.setting.asOf}T00:00`) : 0;
    this.rules = c.worldRules;
    this.plates = c.plates;
    this.authored = [...c.entities.values()].filter((e) => !isGeneratedId(e.id));
  }

  /** Whether something belongs to the town (and is the same in every case set there). */
  has(id: string): boolean {
    return parseId(id)?.namespace === this.namespace;
  }

  /** The stream for what something *is*: the town's, or the case's for what only the case has. Fork it. */
  rngFor(id: string): Rng {
    return this.has(id) ? this.rng : this.caseRng;
  }

  /** A time given relative to T0, for something of the town's: it counts from `asOf` instead. */
  timeFor(id: string, t: GameTime): GameTime {
    return this.has(id) ? this.asOf + t : t;
  }

  /** Birthdays someone from town has had since `asOf`. */
  birthdays(id: string): number {
    if (this.asOf === 0 || !this.has(id)) return 0;
    return Math.floor((Math.floor(-this.asOf / DAY) + this.rng.fork(`birthday:${id}`).int(0, YEAR - 1)) / YEAR);
  }

  get size(): number {
    return this.rules.background.vehicles?.fleet.reduce((n, c) => n + c.count, 0) ?? 0;
  }

  /** Everyone, by slot: the classes of the fleet one after another. */
  get residents(): readonly Resident[] {
    return (this.everyone ??= this.draw());
  }

  /** The residents who have a name, or nobody where the town has no background people. */
  roster(): { owner: Character }[] {
    if (this.size === 0 || !this.plates) return [];
    return this.residents.flatMap(({ owner }) => (owner ? [{ owner }] : []));
  }

  /** Authored plates and numbers that were a resident's. */
  clashes(): readonly TownClash[] {
    if (this.size > 0 && this.plates) void this.residents;
    if (this.rules.background.phones) void this.phoneNumbers();
    return this.found;
  }

  /** Owner's id → phone number, for every resident with a phone. */
  phoneNumbers(): ReadonlyMap<string, string> {
    if (this.numbers) return this.numbers;
    this.numbers = new Map();
    const rules = this.rules.background.phones;
    if (!rules || this.size === 0 || !this.plates) return this.numbers;
    const taken = new Set<string>();
    for (const { owner } of this.residents) {
      if (!owner || owner.profile.age < rules.minAge) continue;
      const n = this.drawNumber(owner.id, taken, rules);
      this.numbers.set(owner.id, n);
      taken.add(n);
    }
    const authored = this.authored.filter((e) => e.kind === "phone").map((e) => ({ id: e.id as string, value: e.attrs[PHONE_NUMBER] })).filter((x) => typeof x.value === "string");
    const by = new Map(authored.map((a) => [a.value as string, a.id]));
    for (const a of by.keys()) taken.add(a);
    for (const [who, n] of this.numbers) {
      const a = by.get(n);
      if (a === undefined) continue;
      this.found.push({ authored: a, attr: PHONE_NUMBER, value: n, resident: who });
      const again = this.drawNumber(`${who}:again`, taken, rules);
      this.numbers.set(who, again);
      taken.add(again);
    }
    return this.numbers;
  }

  /** A number nobody has, for whoever `id` is. The reserved range is for authored numbers. */
  drawNumber(id: string, taken: ReadonlySet<string>, rules: BackgroundPhones): string {
    const own = this.rngFor(id).fork(`phone:${id}`);
    for (let i = 0; i < MAX_TRIES; i++) {
      const n = fill(rules.numberPattern, own);
      if (!taken.has(n) && !(rules.reserved !== undefined && fits(rules.reserved, n))) return n;
    }
    throw new TownError(`Can't find a free phone number for pattern "${rules.numberPattern}" (world rules background.phones)`);
  }

  private draw(): Resident[] {
    const rules = this.rules.background.vehicles!;
    const plates = this.plates!;
    const names = this.rules.background.names;
    const away = plates.outOfState;
    const awayStates = away ? Object.entries(away.states).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([s, w]) => [s, w!] as const) : [];
    const bodies = rules.bodyTypes.map((b) => [b.value, b.weight] as const);
    const colors = rules.colors.map((c) => [c.value, c.weight] as const);
    const taken = new Set<string>();
    const free = (label: string, state: string): string => {
      const own = this.rng.fork(`plate:${label}`);
      for (let i = 0; i < MAX_TRIES; i++) {
        const plate = fill(rules.platePattern, own);
        if (taken.has(plateKey(state, plate))) continue;
        taken.add(plateKey(state, plate));
        return plate;
      }
      throw new TownError(`Can't find a free plate for pattern "${rules.platePattern}"`);
    };

    const people = Array.from({ length: this.size }, (_, i) => {
      const n = pad(i + 1, 4);
      const own = this.rng.fork(`resident:${n}`);
      const [bodyType, color] = [own.weighted(bodies), own.weighted(colors)];
      const person = names ? { name: drawName(names, own), age: own.int(YOUNGEST, OLDEST) } : undefined;
      // Last, so that changing where plates are from changes nothing else.
      const state = away && away.share > 0 && own.chance(away.share) ? own.weighted(awayStates) : plates.home;
      return { n, state, plate: free(n, state), bodyType, color, person };
    });

    // Authored plates win, whichever case they are in: that one resident has another plate there.
    const authored = new Map<string, string>();
    for (const e of this.authored) {
      const [plate, state] = [e.attrs[VEHICLE_ATTR.plate], e.attrs[VEHICLE_ATTR.plateState]];
      if (typeof plate === "string") authored.set(plateKey(typeof state === "string" ? state : plates.home, plate), e.id);
    }
    for (const key of authored.keys()) taken.add(key);

    return people.map((p) => {
      const id = `${this.namespace}:veh.gen.${p.n}`;
      const ownerId = `${this.namespace}:char.gen.${p.n}`;
      const clash = authored.get(plateKey(p.state, p.plate));
      if (clash !== undefined) this.found.push({ authored: clash, attr: VEHICLE_ATTR.plate, value: p.plate, resident: id });
      return {
        vehicle: {
          id,
          kind: "vehicle",
          attrs: {
            [VEHICLE_ATTR.bodyType]: p.bodyType,
            [VEHICLE_ATTR.color]: p.color,
            [VEHICLE_ATTR.plate]: clash === undefined ? p.plate : free(`${p.n}:again`, p.state),
            [VEHICLE_ATTR.plateState]: p.state,
          },
          links: p.person ? [{ rel: REGISTERED_TO, to: ownerId }] : [],
        } as unknown as Entity,
        owner: p.person ? backgroundPerson(ownerId, p.person.name, p.person.age + this.birthdays(ownerId)) : undefined,
      };
    });
  }
}

/** Whether `text` is one that `pattern` (`D` = a digit) could have made. */
export function fits(pattern: string, text: string): boolean {
  return pattern.length === text.length && [...pattern].every((ch, i) => (ch === "D" ? /\d/.test(text[i]!) : ch === text[i]));
}
