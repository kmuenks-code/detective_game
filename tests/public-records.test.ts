import { describe, expect, it } from "vitest";
import { validateCase } from "../compiler/validate";
import { validateRun } from "../compiler/validate/run";
import { readCaseDir, readSettingDir } from "../compiler/read-case";
import type { BakedCase } from "../engine/bake/bake";
import type { RawCaseFiles } from "../engine/load/case-package";
import { clockAt, isWeekend, parseT0Calendar } from "../engine/model/calendar";
import { isGeneratedId } from "../engine/model/ids";
import type { Character } from "../engine/model/character";
import type { Command } from "../engine/runtime/commands";
import { step, type GameState, type Runtime } from "../engine/runtime/game";
import { Session } from "../engine/session";
import { bakeRaw, fileData, loadErrors, run, toyRaw, toyRuntime, V, requests } from "./helpers";

/** Public registers (milestone 8d): deeds, businesses, professional licenses, courts, other filings. */

const id = (s: string) => `case-000:${s}`;
const EVENTS = "truth/public.json";
const ACT = (action: string, query: object, extra: object = {}): Command => ({ type: "act", action: `campaign:act.${action}`, query, citations: [], ...extra }) as never;
const held = (s: GameState, subtype: string) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.subtype === subtype);
const inbox = (s: GameState) => requests(s).flatMap((i) => i.notes);
/** What a search comes back with besides records. */
const notes = (on: Runtime, c: Command) => {
  const r = step(on, run(on, []), c);
  if (!r.ok) throw new Error(r.errors.join("; "));
  return r.result!.notes;
};
const event = (raw: RawCaseFiles, slug: string) => fileData(raw, EVENTS).events.find((e: { id: string }) => e.id === id(`evt.${slug}`));
const field = (session: Session, who: string, f: string) => session.personPage(who)!.sections.flatMap((x) => x.fields).find((x) => x.id === f)!;

const rt = toyRuntime();
const baked = rt.baked;
/** Somebody from the background whose name nobody else has, of whom `fits`. */
const stranger = (b: BakedCase, fits: (id: string) => boolean): Character => {
  const all = [...b.entities.values()].filter((e): e is Character => e.kind === "character");
  const names = all.map((c) => c.name);
  return all.find((c) => isGeneratedId(c.id) && names.filter((n) => n === c.name).length === 1 && fits(c.id))!;
};

describe("property records", () => {
  it("finds a deed by owner or by address, and the place it is for", () => {
    const s = run(rt, [ACT("property_search", { name: "Main Street Holdings" })]);
    expect(s.player.clock).toBe(30);
    expect(held(s, "deed")).toMatchObject([
      { legalBasis: "none", locations: [id("loc.bakery")], data: { from: "Toy Builder", to: "Main Street Holdings", how: "sale", price: 210000, address: "1 Main Street", county: "Toy County", state: "OH" } },
    ]);
    expect(validateRun(baked, s)).toEqual([]);
    const before = run(rt, [ACT("property_search", { name: "toy build*" })]);
    expect(held(before, "deed")).toHaveLength(1);
    const there = run(rt, [ACT("property_search", { address: "1 main street" })]);
    expect(held(there, "deed").map((v) => v.data["to"])).toContain("Main Street Holdings");
  });

  it("makes a place nobody knew of known, so the player can go there", () => {
    const raw = toyRaw();
    const HOME = id("loc.employee_home");
    fileData(raw, "world/public.json").entities.push({ id: id("prop.flat"), kind: "property", attrs: { county: "Hill County", address: "Lot 9" }, links: [{ rel: "parcel_of", to: HOME }] });
    fileData(raw, EVENTS).events.push({ id: id("evt.flat_deed"), t: "D-2000 10:00", type: "deed_recorded", payload: { property: id("prop.flat"), to: "Hill Trust", how: "transfer" }, tags: ["background"] });
    const hills = toyRuntime(raw);
    expect(run(hills, []).player.knownEntities).not.toContain(HOME);
    const s = run(hills, [ACT("property_search", { name: "hill trust", county: "hill" })]);
    expect(held(s, "deed")).toMatchObject([{ data: { address: "Lot 9", county: "Hill County" }, locations: [HOME] }]);
    expect(s.player.knownEntities).toContain(HOME);
    expect(run(hills, [V(HOME)], {}, s).player.location).toBe(HOME);
    expect(notes(hills, ACT("property_search", { name: "hill trust", county: "valley" }))).toEqual([{ code: "no_records" }]);
  });

  it("gives home owners a deed, and renters none; an authored deed replaces it", () => {
    const deeds = (b: BakedCase, who: string) => b.events.filter((e) => e.type === "deed_recorded" && e.payload["to"] === who);
    const of = (attr: string | undefined) => {
      const raw = toyRaw();
      const ch = fileData(raw, "world/characters.json").characters[1];
      if (attr) ch.attrs = { housing: attr };
      return { raw, n: deeds(bakeRaw(raw), ch.id).length };
    };
    expect(of("owns").n).toBe(1);
    expect(of("rents").n).toBe(0);
    const { raw } = of("owns");
    fileData(raw, EVENTS).events.push({ id: id("evt.other_deed"), t: "D-2000 10:00", type: "deed_recorded", payload: { address: "2 Far Road", to: id("char.employee"), how: "gift" }, tags: ["background"] });
    expect(deeds(bakeRaw(raw), id("char.employee")).map((e) => e.id)).toEqual([id("evt.other_deed")]);
    // In the background, a good share of grown-ups own one.
    const people = [...baked.entities.values()].filter((c): c is Character => c.kind === "character" && isGeneratedId(c.id) && c.profile.age >= 25);
    const share = people.filter((c) => deeds(baked, c.id).length === 1).length / people.length;
    expect(share).toBeGreaterThan(0.5);
    expect(share).toBeLessThan(0.7);
  });
});

describe("the other registers", () => {
  it("a business names its owner, known or not, and shows where it is", () => {
    const s = run(rt, [ACT("business_search", { name: "Corner Shop" })]);
    const [reg] = held(s, "business_registration");
    expect(reg!.data["business"]).toBe(id("org.corner_shop"));
    expect(s.player.knownEntities).toEqual(expect.arrayContaining([id("org.corner_shop"), id("loc.corner_shop")]));
    const owner = stranger(baked, (x) => x.includes(".owner.corner_shop"));
    expect(reg!.data["owners"]).toEqual([owner.name]);
    expect(s.player.knownEntities).not.toContain(owner.id);
    // The owner is a person like any other: they have a license, and can be found by name.
    const found = run(rt, [ACT("find_person", { name: owner.name })], {}, s);
    expect(found.player.knownEntities).toContain(owner.id);
    const by = run(rt, [ACT("business_search", { name: "Toy Owner" })]);
    expect(held(by, "business_registration").map((v) => v.data["business"])).toEqual([id("org.bakery")]);
    expect(validateRun(baked, found)).toEqual([]);
  });

  it("a license shows its latest status", () => {
    const s = run(rt, [ACT("professional_license", { name: "Toy Neighbor" })]);
    expect(held(s, "professional_license")).toMatchObject([{ data: { holder: "Toy Neighbor", profession: "Real estate agent", status: "expired", reason: "Not renewed" } }]);
    expect(baked.events.filter((e) => e.type === "license_status_change" && e.actors.includes(id("char.neighbor") as never))).toHaveLength(2);
  });

  it("the courts have suits on both sides, and criminal cases; open ones have no outcome", () => {
    const s = run(rt, [ACT("court_search", { name: "Toy Owner" })]);
    expect(held(s, "court_filing")).toMatchObject([{ data: { kind: "eviction", filedBy: "Main Street Holdings", against: "Toy Owner", status: "open", outcome: null } }]);
    expect(s.world.evidenceProvenance[held(s, "court_filing")[0]!.id]!.identifies).toContain(id("char.owner"));
    const offender = stranger(baked, (x) => baked.events.some((e) => e.type === "criminal_offense" && e.actors.includes(x as never)));
    const t = run(rt, [ACT("court_search", { name: offender.name })]);
    expect(held(t, "court_filing").map((v) => v.data["kind"])).toContain("criminal");
    expect(validateRun(baked, t)).toEqual([]);
    const closed = toyRaw();
    Object.assign(event(closed, "rent_lawsuit"), { tEnd: "D-1 10:00" });
    event(closed, "rent_lawsuit").payload.outcome = "Settled";
    expect(held(run(toyRuntime(closed), [ACT("court_search", { name: "Toy Owner" })]), "court_filing")).toMatchObject([{ data: { status: "closed", outcome: "Settled" } }]);
  });

  it("kinds declared as data are searched by kind, words and time", () => {
    const window = { window: { from: -60 * 1440, to: 0 } };
    const all = run(rt, [ACT("filing_search", { type: "stall_permit" }, window)]);
    expect(held(all, "stall_permit").length).toBeGreaterThan(3);
    const s = run(rt, [ACT("filing_search", { words: "toy owner" }, window)]);
    expect(held(s, "stall_permit")).toMatchObject([{ data: { holder: "Toy Owner", goods: "Bread", fee: 40 } }]);
    expect(validateRun(baked, s)).toEqual([]);
    expect(notes(rt, ACT("filing_search", { words: "toy owner" }, { window: { from: -1440, to: 0 } }))).toEqual([{ code: "no_records" }]);
  });

  it("a public kind isn't a business's to keep", () => {
    const raw = toyRaw();
    fileData(raw, "world/entities.json").entities.find((e: { id: string }) => e.id === id("src.bakery_books")).attrs.keeps = ["order", "stall_permit"];
    expect(loadErrors(raw).map((e) => e.message)).toContainEqual(expect.stringMatching(/kept by the public registers/));
  });
});

describe("a search says little by itself", () => {
  it("is answered for a stranger as for the case's own people, and names nobody new", () => {
    const owner = baked.characters.get(id("char.neighbor") as never)!;
    const other = stranger(baked, (x) => baked.events.some((e) => e.type === "deed_recorded" && e.payload["to"] === x) && !baked.events.some((e) => e.type === "court_filing" && Object.values(e.payload).includes(x)));
    const keys = [owner, other].map((who) => {
      const s = run(rt, [ACT("property_search", { name: who.name })]);
      expect(s.player.knownEntities.filter((x) => /:char\./.test(x) && !run(rt, []).player.knownEntities.includes(x))).toEqual([]);
      return held(s, "deed").filter((v) => v.data["to"] === who.name).map((v) => Object.entries(v.data).filter(([, x]) => x !== null).map(([k]) => k));
    });
    expect(keys[0]).toEqual(keys[1]);
  });

  it("too many matches return none of them", () => {
    const c = ACT("property_search", { address: "st*" });
    expect(held(run(rt, [c]), "deed")).toEqual([]);
    expect(notes(rt, c)).toEqual([expect.objectContaining({ code: "too_many_matches", limit: 25 })]);
  });

  it("the person page says when nothing was found under exactly their name, and only then", () => {
    const EMPLOYEE = id("char.employee");
    const page = (c: Command) => field(new Session(rt, run(rt, [c])), EMPLOYEE, "court");
    expect(page(ACT("court_search", { name: "Toy Employee" }))).toMatchObject({ values: [], nothingOnFileAt: 30 });
    expect(page(ACT("court_search", { name: "Employee" })).nothingOnFileAt).toBeUndefined();
    expect(page(ACT("court_search", { name: "Toy Empl*" })).nothingOnFileAt).toBeUndefined();
    const owner = field(new Session(rt, run(rt, [ACT("court_search", { name: "Toy Owner" })])), id("char.owner"), "court");
    expect(owner.values).toHaveLength(1);
    expect(owner.nothingOnFileAt).toBeUndefined();
  });

  it("a deed is no grounds for a subpoena; a court filing can be", () => {
    const deed = run(rt, [V(id("loc.bakery")), ACT("property_search", { name: "Main Street Holdings" }), ACT("court_search", { name: "Toy Owner" })]);
    const ask = (subtype: string) => run(rt, [ACT("numbers_of", undefined as never, { target: id("char.owner") }), ACT("request_call_records", undefined as never, { target: id("phone.owner"), window: { from: -1440, to: -300 }, authorization: "subpoena", citations: [held(deed, subtype)[0]!.id] })], {}, deed);
    const answer = (subtype: string) => inbox(run(rt, [{ type: "wait", until: "inbox" }], {}, ask(subtype)));
    expect(answer("deed")).toEqual([expect.objectContaining({ code: "denied" })]);
    expect(answer("court_filing")).toEqual([expect.objectContaining({ code: "granted" })]);
  });
});

describe("one town", () => {
  /** The toy case in Toy Town, whose setting has a business and keeps the registers. */
  const inTown = (change: (raw: RawCaseFiles) => void = () => {}): BakedCase => {
    const raw = toyRaw();
    const root = "tests/fixtures/settings/toy_town";
    const m = fileData(raw, "manifest.json");
    m.setting = "toy_town";
    delete m.plates;
    raw.setting = JSON.parse(JSON.stringify(readSettingDir(root, root).setting));
    raw.setting!.files = [...raw.setting!.files, { path: "world/shops.json", data: { entities: [{ id: "campaign:org.forge", kind: "organization", attrs: { name: "The Forge" } }] } }];
    change(raw);
    return bakeRaw(raw);
  };

  it("residents keep their home, deed, court history and business from case to case", () => {
    const a = inTown();
    const b = inTown((raw) => (fileData(raw, "manifest.json").seed = "another case"));
    const filed = (c: BakedCase) => new Map(c.events.filter((e) => ["deed_recorded", "court_filing", "business_filing"].includes(e.type) && e.id.includes(".campaign.")).map((e) => [e.id, e]));
    const [x, y] = [filed(a), filed(b)];
    const people = [...a.entities.keys()].filter((k) => k.startsWith("campaign:char.") && b.entities.has(k));
    expect(people.length).toBeGreaterThan(50);
    const both = [...x].filter(([k]) => y.has(k));
    expect(both.length).toBeGreaterThan(30);
    for (const [k, e] of both) expect(y.get(k)).toEqual(e);
    // Whoever is in both has a record in both, or in neither.
    const slugs = people.map((p) => `.campaign.char.${p.split("char.")[1]}`);
    for (const k of x.keys()) if (slugs.some((s) => k.endsWith(s))) expect(y.has(k), k).toBe(true);
    expect([...x.keys()].some((k) => k.endsWith(".business.campaign.org.forge"))).toBe(true);
    expect(a.entities.get("campaign:char.gen.owner.forge")).toEqual(b.entities.get("campaign:char.gen.owner.forge"));
  });
});

describe("checks", () => {
  it("offices take filings on weekdays in the daytime", () => {
    const anchor = parseT0Calendar(baked.manifest.t0Calendar!);
    const filed = baked.events.filter((e) => ["deed_recorded", "court_filing", "business_filing", "license_status_change"].includes(e.type) && isGeneratedId(e.id));
    expect(filed.length).toBeGreaterThan(100);
    for (const c of filed.map((e) => clockAt(e.t, anchor))) expect(!isWeekend(c.weekday) && c.hour >= 9 && c.hour < 16).toBe(true);
  });

  it("bakes clean on other seeds, and without the registers makes none of it", () => {
    for (const seed of ["a", "b"]) expect(validateCase(bakeRaw(toyRaw(), { seed })).filter((f) => f.severity === "error")).toEqual([]);
    const raw = JSON.parse(JSON.stringify(readCaseDir("cases/case-002").raw)) as RawCaseFiles;
    const b = bakeRaw(raw);
    expect(b.events.some((e) => ["deed_recorded", "court_filing", "business_filing"].includes(e.type))).toBe(false);
    expect(b.generatedEntities.some((e) => e.id.includes(".owner."))).toBe(false);
  });

  it("a deed says what changed hands; one source keeps the registers; names must exist", () => {
    const errors = (change: (raw: RawCaseFiles) => void) => {
      const raw = toyRaw();
      change(raw);
      return loadErrors(raw).map((e) => e.message).join("\n");
    };
    expect(errors((r) => { delete event(r, "bakery_building_sold").payload.place; delete event(r, "bakery_building_sold").payload.address; })).toMatch(/Say what changed hands/);
    expect(errors((r) => (fileData(r, "world/public.json").entities = []))).toMatch(/public records source/);
    expect(errors((r) => (event(r, "rent_lawsuit").payload.against = id("char.nobody")))).toMatch(/char\.nobody/);
  });
});
