import { z } from "zod";
import { isRegistered } from "../bake/owners";
import { drawName } from "../bake/town";
import type { Character } from "../model/character";
import type { Entity } from "../model/entity";
import type { WorldEvent } from "../model/event";
import { Slug, isGeneratedId, parseId, type EntityId, type EvtId, type LocId, type SubsystemId } from "../model/ids";
import { BUSINESS_FORMS, BUSINESS_STATUS, COURT_KINDS, LICENSE_STATES, TRANSFERS } from "../model/public-record";
import { clockAt, type CalendarAnchor } from "../model/calendar";
import { GameTime } from "../model/time";
import type { EvidenceDraft, Resolver, ResolverInput, ResolverOutput, ResolverWorld } from "../runtime/resolvers";
import type { CaseVocabulary } from "./case-vocabulary";
import { NAME_HINT, SearchWords, checkOneSource, cmpStr, partiesIn, relevanceOf, requestProblems, sourceOfType, wordSearch } from "./common";
import { LIVES_AT, OUT_OF_AREA, PERSON_ATTR } from "./core.vocab";
import { OFFENSE } from "./police.vocab";
import { BUSINESS_FILING, COUNTY, COURT_FILING, DEED, HOUSING, LICENSE_STATUS, OWNS, PARCEL_OF, PROFESSION, PUBLIC_RECORDS, PUBLIC_VOCABULARY, REGISTERED_AS, STATE } from "./public-records.vocab";
import { declaredKinds } from "./record-kinds";
import type { BakeEventsContext, ColumnSpec, QueryField, SubsystemDef } from "./types";

/**
 * Public registers (DESIGN §6.2): deeds, business registrations, professional licenses and court
 * filings, and any other filing declared as data (a lien, a permit, the minutes of a council).
 * Anybody may look, so there is no legal basis to find, only the time it takes. Every search goes
 * by words: part of a name, or an address.
 *
 * Who owns what is written as a name. People share names, so a deed makes nobody known. A place is
 * another matter: the deed to one says where it is, and then the player can go there.
 *
 * Homes, businesses and professions have their records whether a case writes them or not, drawn
 * from the town's own streams (`bakePublicRecords`), so a stranger's search comes back like a
 * suspect's. Old court cases go to background people only, as old offenses do.
 */

const Name = z.string().nullable();

export const Deed = z.strictObject({ from: Name, to: z.string(), how: z.enum(TRANSFERS), price: z.number().nullable(), address: z.string().nullable(), county: z.string().nullable(), state: z.string().nullable() });
export const BusinessRegistration = z.strictObject({ business: z.string(), form: z.enum(BUSINESS_FORMS), owners: z.array(z.string()), agent: Name, status: z.enum(BUSINESS_STATUS), since: GameTime });
export const ProfessionalLicense = z.strictObject({ holder: z.string(), profession: z.string(), status: z.enum(LICENSE_STATES), since: GameTime, reason: z.string().nullable() });
export const CourtCase = z.strictObject({ kind: z.enum([...COURT_KINDS, "criminal"]), filedBy: z.string(), against: Name, about: z.string().nullable(), status: z.enum(["open", "closed"]), outcome: z.string().nullable() });

/** Who brings a criminal case. */
const PROSECUTION = "The State";

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** Enum words as records show them in a text column. */
const words = (slug: string) => `${slug[0]!.toUpperCase()}${slug.slice(1).replace(/_/g, " ")}`;

interface Found {
  draft: EvidenceDraft;
  reveals: EntityId[];
}

type Data = EvidenceDraft["view"]["data"];

/** A record of the registers: the events behind it, what it says, and the place it is about. */
function found(world: ResolverWorld, source: Entity | Character, subtype: string, events: readonly WorldEvent[], data: Data, identifies: readonly string[], place: string | null = null, also: readonly string[] = []): Found {
  return {
    draft: {
      view: {
        category: PUBLIC_RECORDS as SubsystemId,
        subtype,
        source: source.id as EntityId,
        eventTime: events.at(-1)!.t,
        characters: [],
        locations: place === null ? [] : [place as LocId],
        data,
        reliability: world.baked.worldRules.reliability[PUBLIC_RECORDS] ?? 0.98,
      },
      derivedFrom: events.map((e) => e.id as EvtId),
      relevance: relevanceOf(events),
      identifies: [...new Set(place === null ? identifies : [...identifies, place])] as EntityId[],
    },
    reveals: [source.id, ...also] as EntityId[],
  };
}

const eventsOf = (world: ResolverWorld, input: ResolverInput, types: readonly string[]) => world.events().filter((e) => types.includes(e.type) && e.t <= input.requestedAt);

/** What a search comes back with, or a note when that is nothing, or too much to go through. */
function results(world: ResolverWorld, all: readonly Found[]): ResolverOutput {
  const limit = world.baked.worldRules.publicRecords.maxResults;
  if (all.length > limit) return { evidence: [], reveals: [], notes: [{ code: "too_many_matches", count: all.length, limit }] };
  return {
    evidence: all.map((f) => f.draft),
    reveals: [...new Set(all.flatMap((f) => f.reveals))].sort(cmpStr),
    notes: all.length ? [] : [{ code: "no_records" }],
  };
}

/** Runs a search over the registers of the case. */
function search(read: (input: ResolverInput, world: ResolverWorld, source: Entity | Character) => readonly Found[]): Resolver {
  return (input, world) => {
    const source = sourceOfType(world.baked.entities.values(), PUBLIC_RECORDS);
    return source ? results(world, read(input, world, source)) : { evidence: [], reveals: [], notes: [{ code: "no_records" }] };
  };
}

const anyOf = (fits: (written: string) => boolean, names: readonly (string | null)[]) => names.some((n) => n !== null && fits(n));

// ---------- Deeds ----------

const PropertyQuery = z
  .strictObject({ name: SearchWords.optional(), address: SearchWords.optional(), county: z.string().trim().min(1).optional() })
  .refine((q) => q.name !== undefined || q.address !== undefined, { message: "Give a name or an address" });

function deedOf(world: ResolverWorld, source: Entity | Character, e: WorldEvent): Found {
  const { name, people } = partiesIn(world);
  const property = world.entity(str(e.payload["property"]) ?? "");
  const place = str(e.payload["place"]) ?? property?.links.find((l) => l.rel === PARCEL_OF)?.to ?? null;
  const at = place === null ? undefined : world.entity(place);
  // Something that is only a place or an address is where the register is, unless it says otherwise.
  const here = property ? {} : source.attrs;
  const of = (key: string) => [e.payload[key], property?.attrs[key], at?.attrs[key], key === "address" ? undefined : (here as Record<string, unknown>)[key]].map(str).find((v) => v !== null) ?? null;
  const data = { from: name(e.payload["from"]), to: name(e.payload["to"])!, how: str(e.payload["how"]), price: num(e.payload["price"]), address: of("address"), county: of(COUNTY), state: of(STATE) };
  return found(world, source, "deed", [e], data, [...people(), ...(property ? [property.id] : [])], place);
}

const propertySearch = search((input, world, source) => {
  const q = PropertyQuery.parse(input.query ?? {});
  const [named, located, county] = [q.name, q.address, q.county].map((x) => (x === undefined ? () => true : wordSearch(x)));
  return eventsOf(world, input, [DEED])
    .map((e) => deedOf(world, source, e))
    .filter(({ draft: { view } }) => {
      const d = view.data as z.infer<typeof Deed>;
      const place = view.locations.map((l) => str(world.entity(l)?.attrs["name"]));
      return (q.name === undefined || anyOf(named!, [d.from, d.to])) && (q.address === undefined || anyOf(located!, [d.address, ...place])) && (q.county === undefined || anyOf(county!, [d.county]));
    });
});

// ---------- Businesses ----------

const NameQuery = z.strictObject({ name: SearchWords });

const businessSearch = search((input, world, source) => {
  const fits = wordSearch(NameQuery.parse(input.query ?? {}).name);
  // Each business's filings, by the organization or by the name of one that is only a name.
  const filings = new Map<string, WorldEvent[]>();
  for (const e of eventsOf(world, input, [BUSINESS_FILING])) {
    const key = e.actors.find((a) => parseId(a)?.kind === "org") ?? str(e.payload["name"]);
    if (key !== null) filings.set(key, [...(filings.get(key) ?? []), e]);
  }
  return [...filings].flatMap(([key, events]) => {
    const { name, people } = partiesIn(world);
    const org = world.entity(key);
    const last = events.at(-1)!;
    /** What the latest filing that says it has: a change needn't repeat the rest. */
    const latest = (k: string) => events.filter((e) => e.payload[k] !== undefined).at(-1)?.payload[k];
    const owners = list(events.filter((e) => list(e.payload["owners"]).length > 0).at(-1)?.payload["owners"]).map((o) => name(o)!);
    const called = org ? String(org.attrs["name"] ?? "") : key;
    if (!anyOf(fits, [called, ...owners])) return [];
    const data = { business: org?.id ?? key, form: str(latest("form")) ?? "llc", owners, agent: name(latest("agent")), status: str(latest("status")) ?? "active", since: events[0]!.t };
    const place = org?.links.find((l) => l.rel === "located_at")?.to ?? null;
    return [found(world, source, "business_registration", events.length > 1 ? [events[0]!, last] : events, data, [...people(), ...(org ? [org.id] : [])], place, org ? [org.id] : [])];
  });
});

// ---------- Professional licenses ----------

const licenseSearch = search((input, world, source) => {
  const fits = wordSearch(NameQuery.parse(input.query ?? {}).name);
  const latest = new Map<string, WorldEvent>();
  for (const e of eventsOf(world, input, [LICENSE_STATUS])) {
    const who = e.actors.find((a) => parseId(a)?.kind === "char");
    if (who) latest.set(who, e);
  }
  return [...latest].flatMap(([id, e]) => {
    const who = world.entity(id) as Character;
    if (!fits(who.name)) return [];
    const data = { holder: who.name, profession: str(e.payload["profession"]) ?? str(who.attrs[PROFESSION]) ?? "Unknown", status: str(e.payload["status"]), since: e.t, reason: str(e.payload["reason"]) };
    return [found(world, source, "professional_license", [e], data, [id])];
  });
});

// ---------- Courts ----------

function courtCase(world: ResolverWorld, source: Entity | Character, e: WorldEvent, at: GameTime): Found | undefined {
  const { name, people } = partiesIn(world);
  if (e.type === OFFENSE) {
    const against = name(e.actors[0]);
    const disposition = str(e.payload["disposition"]) ?? "pending";
    const open = disposition === "pending";
    return found(world, source, "court_filing", [e], { kind: "criminal", filedBy: PROSECUTION, against, about: str(e.payload["charge"]), status: open ? "open" : "closed", outcome: open ? null : words(disposition) }, people());
  }
  const closed = e.tEnd !== undefined && e.tEnd <= at;
  const data = { kind: str(e.payload["kind"]), filedBy: name(e.payload["filedBy"])!, against: name(e.payload["against"]), about: str(e.payload["about"]), status: closed ? "closed" : "open", outcome: closed ? str(e.payload["outcome"]) : null };
  return found(world, source, "court_filing", [e], data, people());
}

const courtSearch = search((input, world, source) => {
  const fits = wordSearch(NameQuery.parse(input.query ?? {}).name);
  return eventsOf(world, input, [COURT_FILING, OFFENSE]).flatMap((e) => {
    const c = courtCase(world, source, e, input.requestedAt);
    const d = c?.draft.view.data as z.infer<typeof CourtCase> | undefined;
    return c && anyOf(fits, [d!.filedBy === PROSECUTION ? null : d!.filedBy, d!.against]) ? [c] : [];
  });
});

// ---------- Everything else that is public ----------

const FilingQuery = z.strictObject({ type: Slug.optional(), words: SearchWords.optional() });

const filingSearch: Resolver = (input, world) => {
  const source = sourceOfType(world.baked.entities.values(), PUBLIC_RECORDS);
  if (!source || !input.window) return { evidence: [], reveals: [] };
  const { from, to } = input.window;
  const q = FilingQuery.parse(input.query ?? {});
  const fits = q.words === undefined ? undefined : wordSearch(q.words);
  const kinds = [...declaredKinds(world.baked.vocabulary, "public")].filter(([k]) => q.type === undefined || k === q.type);
  const kindOf = new Map(kinds.map(([k, r]) => [r.event, { k, r }]));
  const all = eventsOf(world, input, [...kindOf.keys()]).flatMap((e): Found[] => {
    if (e.t < from || e.t > to) return [];
    const { k, r } = kindOf.get(e.type)!;
    const { name, people } = partiesIn(world);
    const data = r.read(e, name);
    const place = e.location ?? null;
    const shown = [...Object.values(data), place === null ? null : world.entity(place)?.attrs["name"]].filter((v): v is string => typeof v === "string");
    if (fits && !fits(shown.join(" "))) return [];
    return [found(world, source, k, [e], data, people(), place)];
  });
  return { evidence: all.map((f) => f.draft), reveals: [...new Set(all.flatMap((f) => f.reveals))].sort(cmpStr), notes: all.length ? [] : [{ code: "no_records" }] };
};

/** The event type a public kind of record is made from. */
export const eventOfFiling = (vocabulary: CaseVocabulary, kind: string): string | undefined => declaredKinds(vocabulary, "public").get(kind)?.event;

/** The names of the kinds of public filing a case has besides the engine's own. */
export const filingKindsIn = (vocabulary: CaseVocabulary): string[] => [...declaredKinds(vocabulary, "public").keys()];

// ---------- What is on file without anyone writing it ----------

const YEAR = 365 * 1440;
/** Registers take filings on weekdays, from 09:00 to 16:00. */
const OFFICE = { opens: 540, minutes: 420 } as const;

/** An hour an office was open, on the day of `t` or the Friday before. The hour keeps its place in the day, so nothing is drawn. */
function officeTime(t: GameTime, anchor: CalendarAnchor): GameTime {
  const { minuteOfDay, weekday } = clockAt(t, anchor);
  const back = weekday === 6 ? 1 : weekday === 0 ? 2 : 0;
  return t - minuteOfDay - back * 1440 + OFFICE.opens + Math.floor((minuteOfDay * OFFICE.minutes) / 1440);
}

function bakePublicRecords(ctx: BakeEventsContext): { events: WorldEvent[]; origin: Map<string, string> } {
  const events: WorldEvent[] = [];
  const origin = new Map<string, string>();
  const rules = ctx.rules.background.publicRecords;
  const names = ctx.rules.background.names;
  if (!rules) return { events, origin };
  const slugOf = (id: string) => {
    const p = parseId(id)!;
    return `${p.namespace.replace(/-/g, "_")}.${p.kind}.${p.slug}`;
  };
  const add = (kind: string, of: string, e: { t: GameTime; tEnd?: GameTime; type: string; actors: string[]; payload: Record<string, unknown> }) => {
    const id = `${ctx.namespace}:evt.gen.${kind}.${slugOf(of)}`;
    const [t, tEnd] = [e.t, e.tEnd].map((x) => (x === undefined ? undefined : officeTime(x, ctx.anchor)));
    events.push({ id, tags: ["background"], facts: [], conveys: [], ...e, t, ...(tEnd === undefined ? {} : { tEnd }) } as unknown as WorldEvent);
    origin.set(id, of);
  };
  const all = [...ctx.entities.values()].sort((a, b) => cmpStr(a.id, b.id));
  const people = all.filter((e): e is Character => e.kind === "character");
  const authored = (type: string) => ctx.events.filter((e) => e.type === type);
  /** Years before the town's own date, as minutes. */
  const ago = (years: number) => -Math.round(years * YEAR);

  // Homes. Every draw is made whoever it is, so writing one person's housing changes nobody else's.
  const bought = new Set(authored(DEED).map((e) => e.payload["to"]));
  for (const ch of people) {
    const rng = ctx.town.rngFor(ch.id).fork(`home:${ch.id}`);
    const [owns, share, dollars, seller] = [rng.chance(rules.homes.share), rng.next(), rng.int(rules.homes.price[0], rules.homes.price[1]), names ? drawName(names, rng) : undefined];
    const address = ch.attrs[PERSON_ATTR.address];
    const age = ch.profile.age - ctx.town.birthdays(ch.id);
    const says = ch.attrs[HOUSING];
    if (says === "rents" || (says === undefined && (!owns || age < rules.homes.minAge || ch.attrs[OUT_OF_AREA] === true)) || typeof address !== "string" || bought.has(ch.id)) continue;
    const home = ch.links.find((l) => l.rel === LIVES_AT && parseId(l.to)?.kind === "loc")?.to;
    const [from, to] = rules.homes.bought;
    const years = Math.max(0.2, Math.min(from + (to - from) * share, age - rules.homes.minAge + 1));
    add("deed", ch.id, {
      t: ctx.town.timeFor(ch.id, ago(years)),
      type: DEED,
      actors: [],
      payload: {
        ...(home === undefined ? {} : { place: home }),
        address,
        ...(seller === undefined ? {} : { from: seller }),
        to: ch.id,
        how: "sale",
        price: Math.round(dollars / 500) * 500,
      },
    });
  }

  // Businesses, in the name of whoever owns them.
  const filed = new Set(authored(BUSINESS_FILING).flatMap((e) => e.actors as readonly string[]));
  const ownersOf = new Map<string, string[]>();
  for (const e of all) for (const l of e.links) if (l.rel === OWNS) ownersOf.set(l.to, [...(ownersOf.get(l.to) ?? []), e.id]);
  for (const org of all.filter((e) => isRegistered(e) && !filed.has(e.id))) {
    const rng = ctx.town.rngFor(org.id).fork(`business:${org.id}`);
    const [form, uses, agent, share] = [rng.weighted(rules.businesses.forms.map((f) => [f.value, f.weight] as const)), rng.chance(rules.businesses.withAgent), rng.pick(rules.businesses.agents), rng.next()];
    const owners = ownersOf.get(org.id) ?? [];
    const [from, to] = rules.businesses.registered;
    const oldest = Math.min(to, ...owners.map((o) => (ctx.entities.get(o)?.kind === "character" ? (ctx.entities.get(o) as Character).profile.age - 21 : to)));
    add("business", org.id, {
      t: ctx.town.timeFor(org.id, ago(Math.max(from, from + (oldest - from) * share))),
      type: BUSINESS_FILING,
      actors: [org.id],
      payload: { form: org.attrs[REGISTERED_AS] ?? form, owners, ...(uses || owners.length === 0 ? { agent } : { agent: owners[0] }) },
    });
  }

  // Professions: those written down, and the roles on a schedule that take a license.
  const changes = authored(LICENSE_STATUS);
  const roles = new Map<string, string>();
  for (const e of ctx.events) {
    const [who, profession] = [e.payload["employee"], rules.licensedRoles[String(e.payload["role"])]];
    if (e.type === "shift" && typeof who === "string" && profession !== undefined && !roles.has(who)) roles.set(who, profession);
  }
  for (const ch of people) {
    const profession = str(ch.attrs[PROFESSION]) ?? roles.get(ch.id);
    const own = changes.filter((e) => e.actors.includes(ch.id));
    if (profession === undefined || own.some((e) => e.payload["status"] === "active")) continue;
    const rng = ctx.town.rngFor(ch.id).fork(`profession:${ch.id}`);
    const years = rng.int(1, Math.max(1, ch.profile.age - ctx.town.birthdays(ch.id) - 27));
    // Issued before anything happened to it.
    add("profession", ch.id, { t: Math.min(ctx.town.timeFor(ch.id, ago(years)), ...own.map((e) => e.t - YEAR)), type: LICENSE_STATUS, actors: [ch.id], payload: { profession, status: "active" } });
  }

  // Old court cases of background people. The case's own have only what it gives them.
  for (const ch of people.filter((p) => isGeneratedId(p.id))) {
    const rng = ctx.town.rngFor(ch.id).fork(`court:${ch.id}`);
    const years = Math.min(rules.court.maxYearsAgo, ch.profile.age - ctx.town.birthdays(ch.id) - 18);
    if (!rng.chance(rules.court.share) || years < 1) continue;
    const c = rng.weighted(rules.court.catalog.map((x) => [x, x.weight] as const));
    const t = ctx.town.timeFor(ch.id, -rng.int(YEAR, (years + 1) * YEAR - 1));
    const other = c.other === "nobody" ? undefined : c.other === "someone" ? (names ? drawName(names, rng) : "Somebody") : rng.pick(c.other);
    const sides = c.filed === "person" ? { filedBy: ch.id, ...(other === undefined ? {} : { against: other }) } : { filedBy: other, against: ch.id };
    add("court", ch.id, { t, tEnd: t + rng.int(20, 330) * 1440, type: COURT_FILING, actors: [], payload: { kind: c.kind, ...sides, ...(c.about === undefined ? {} : { about: c.about }), outcome: rng.pick(c.outcomes) } });
  }
  return { events, origin };
}

// ---------- The subsystem ----------

const nameField: QueryField = { name: "name", label: "Name", kind: "text", optional: false, takes: "name", hint: NAME_HINT };

const courtColumns: readonly ColumnSpec[] = [
  { key: "kind", label: "Kind", format: "enum" },
  { key: "filedBy", label: "Filed by", format: "name" },
  { key: "against", label: "Against", format: "name" },
  { key: "about", label: "About", format: "text" },
  { key: "status", label: "Status", format: "enum" },
  { key: "outcome", label: "Outcome", format: "text" },
];

const EVENTS_OF: Readonly<Record<string, readonly string[]>> = {
  deed: [DEED],
  business_registration: [BUSINESS_FILING],
  professional_license: [LICENSE_STATUS],
  court_filing: [COURT_FILING, OFFENSE],
};

export const PUBLIC_SUBSYSTEM: SubsystemDef = {
  id: PUBLIC_RECORDS,
  label: "Public records",
  desk: "records",
  vocabulary: PUBLIC_VOCABULARY,
  resolvers: { property_search: propertySearch, business_search: businessSearch, professional_license: licenseSearch, court_search: courtSearch, filing_search: filingSearch },
  queries: {
    property: {
      schema: PropertyQuery,
      fields: () => [
        { ...nameField, label: "Owner, now or before", optional: true },
        { name: "address", label: "Address", kind: "text", optional: true, hint: "Any part of it; * = any run of letters (e.g. 12 Main)" },
        { name: "county", label: "County", kind: "text", optional: true },
      ],
    },
    business: { schema: NameQuery, fields: () => [{ ...nameField, label: "Business or owner" }] },
    professional: { schema: NameQuery, fields: () => [nameField] },
    court: { schema: NameQuery, fields: () => [nameField] },
    filing: {
      schema: FilingQuery,
      fields: ({ vocabulary }) => [
        { name: "type", label: "Kind of filing", kind: "select", optional: true, options: filingKindsIn(vocabulary) },
        { name: "words", label: "Words in it", kind: "text", optional: true, takes: "name", hint: "A name, an address, or any word; * = any run of letters" },
      ],
    },
  },
  evidence: {
    deed: {
      label: "Deed",
      reference: true,
      data: Deed,
      columns: [
        { key: "from", label: "From", format: "name" },
        { key: "to", label: "To", format: "name" },
        { key: "how", label: "How", format: "enum" },
        { key: "price", label: "Price", format: "money" },
        { key: "address", label: "Address", format: "text" },
        { key: "county", label: "County", format: "text" },
        { key: "state", label: "State", format: "text" },
      ],
      about: [
        { subject: "to", fields: { properties: { columns: ["address", "county", "state", "@time"], note: "deed to this name" } } },
        { subject: "from", fields: { properties: { columns: ["address", "county", "state", "@time"], note: "passed on by this name" } } },
      ],
    },
    business_registration: {
      label: "Business registration",
      reference: true,
      data: BusinessRegistration,
      columns: [
        { key: "business", label: "Business", format: "entity" },
        { key: "form", label: "Kind", format: "enum" },
        { key: "owners", label: "Owners and officers", format: "name" },
        { key: "agent", label: "Takes its mail", format: "name" },
        { key: "status", label: "Status", format: "enum" },
        { key: "since", label: "Registered", format: "time" },
      ],
      about: [{ subject: "owners", fields: { businesses: { columns: ["business", "form", "status"] } } }],
    },
    professional_license: {
      label: "Professional license",
      reference: true,
      data: ProfessionalLicense,
      columns: [
        { key: "holder", label: "Holder", format: "name" },
        { key: "profession", label: "Profession", format: "text" },
        { key: "status", label: "Status", format: "enum" },
        { key: "since", label: "Since", format: "time" },
        { key: "reason", label: "Reason", format: "text" },
      ],
      about: [{ subject: "holder", fields: { credentials: { columns: ["profession", "status", "@time"] } } }],
    },
    court_filing: {
      label: "Court filing",
      data: CourtCase,
      columns: courtColumns,
      about: [
        { subject: "filedBy", fields: { court: { columns: ["kind", "about", "outcome", "@time"], note: "filed by this name" } } },
        { subject: "against", fields: { court: { columns: ["kind", "about", "outcome", "@time"], note: "filed against this name" } } },
      ],
    },
  },
  declaredEvidence: (vocabulary) => Object.fromEntries([...declaredKinds(vocabulary, "public")].map(([k, r]) => [k, r.spec])),
  nameChecks: { property_search: ["properties"], business_search: ["businesses"], professional_license: ["credentials"], court_search: ["court"] },
  checkCase: (entities, _rules, err) => checkOneSource(entities, PUBLIC_RECORDS, "public records source", err),
  checkProvenance(i) {
    const source = i.baked.entities.get(i.view.source);
    const wanted = EVENTS_OF[i.view.subtype] ?? [eventOfFiling(i.baked.vocabulary, i.view.subtype)];
    const problems = i.events.filter((e) => !wanted.includes(e.type)).map((e) => `${e.id} (${e.type}) is not what a ${i.view.subtype} record is made from`);
    if (source?.attrs["sourceType"] !== PUBLIC_RECORDS) return [...problems, `a public record's source must be the public records, not ${i.view.source}`];
    return [...problems, ...requestProblems(i, source)];
  },
  bakeEvents: bakePublicRecords,
};
