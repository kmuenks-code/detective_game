import { describe, expect, it } from "vitest";
import { validateRun } from "../compiler/validate/run";
import type { RawCaseFiles } from "../engine/load/case-package";
import type { Command } from "../engine/runtime/commands";
import { availableActions, gameHash, step, type GameState, type Runtime } from "../engine/runtime/game";
import { bakeRaw, by, expectNoErrors, fileData, getConsentTo, I, loadErrors, requests, run, toyRaw, toyRuntime, V } from "./helpers";
import { makeRuntime } from "../engine/runtime/game";
import { loadRaw } from "./helpers";
import { readCaseDir } from "../compiler/read-case";

/** Going into places, searching, taking things and samples, and the lab (milestone 8f), on the toy cases. */

const id = (s: string) => `case-000:${s}`;
const HOME = id("loc.employee_home");
const VAN = id("veh.van");
const OWNER = id("char.owner");
const EMPLOYEE = id("char.employee");
const INBOX: Command = { type: "wait", until: "inbox" };
const act = (action: string, target: string, extra: object = {}): Command => ({ type: "act", action: `campaign:act.${action}`, target, citations: [], ...extra }) as never;
const warrant = (...citations: string[]) => ({ authorization: "warrant", citations });
const held = (s: GameState, subtype?: string) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.category === "physical" && (subtype === undefined || v.subtype === subtype));
const hiddenOf = (s: GameState, evId: string) => s.world.evidenceProvenance[evId as never]!;
const offer = (rt: Runtime, s: GameState, action: string) => availableActions(rt, s).find((o) => o.id === `campaign:act.${action}`);
const noErrors = (rt: Runtime, s: GameState) => expectNoErrors(validateRun(rt.baked, s));

/** A second post, so there are two records about the employee. */
const twoPosts = (raw: RawCaseFiles) => fileData(raw, "truth/online.json").events.push({ id: id("evt.employee_posts_again"), t: -200, type: "social_post", actors: [EMPLOYEE, id("social.employee")], payload: { text: "Long night." }, tags: ["background"] });
/** What the employee posts: records about them. */
const POSTS: Command[] = [{ type: "act", action: "campaign:act.find_accounts", query: { name: "rolls*" }, citations: [] } as never, act("view_posts", id("social.employee"), { window: { from: -100000, to: 0 } })];
const postsIn = (s: GameState) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.category === "social" && v.subtype === "post").map((v) => v.id as string);

const rt = toyRuntime();
const police = run(rt, [act("police_vehicle_check", VAN)]);
/** The report that the van is gone, and footage of it going: two records about the van and the employee. */
const footage = run(rt, [V(id("loc.main_street")), act("request_footage", id("src.main_st_camera"), { window: { from: -420, to: -400 } }), INBOX]);
const vanSeen = Object.values(footage.player.evidence).find((e) => e.item.data["plate"] === "TOY-001")!.item.id;

describe("visits", () => {
  it("show a private place from outside: the cars, and that it is private, but not what is in it", () => {
    const raw = toyRaw();
    fileData(raw, "world/physical.json").entities.push({ id: id("obj.radio"), kind: "object", attrs: { name: "Radio" }, initialLocation: HOME });
    fileData(raw, "manifest.json").knownAtStart.push(HOME);
    const there = toyRuntime(raw);
    const s = run(there, [V(HOME)]);
    expect(s.player.knownEntities).not.toContain(id("obj.radio"));
    const r = step(there, run(there, []), V(HOME));
    expect(r.ok && r.result?.notes).toEqual([{ code: "private_place" }]);
  });

  it("show what lies about elsewhere, but not what is in a vehicle", () => {
    const bakery = run(rt, [V(id("loc.bakery"))]);
    expect(bakery.player.knownEntities).toContain(id("obj.ledger"));
    const lot = run(rt, [V(id("loc.river_lot"))]);
    expect(lot.player.knownEntities).toContain(VAN);
    expect(lot.player.knownEntities).not.toContain(id("obj.glove"));
  });
});

describe("a vehicle that has gone", () => {
  it("is no longer where the player thought, once they have looked; nobody says where it went", () => {
    const raw = toyRaw();
    fileData(raw, "behaviors/schedule.json").schedule.push({ id: id("sched.van_gone"), at: 60, effects: [{ type: "appendEvents", events: [{ id: id("evt.van_gone"), type: "entity_relocated", actors: [VAN], location: HOME, payload: { entity: VAN, from: id("loc.river_lot") }, tags: ["core"] }] }, { type: "relocateEntity", entity: VAN, to: HOME }] });
    const moved = toyRuntime(raw);
    const before = run(moved, [V(id("loc.river_lot"))]);
    expect(before.player.knownLocations[VAN as never]).toBe(id("loc.river_lot"));
    const after = run(moved, [{ type: "wait", minutes: 90 }, V(id("loc.river_lot"))], {}, before);
    expect(after.player.knownLocations[VAN as never]).toBeUndefined();
    expect(after.player.knownEntities).not.toContain(HOME);
  });
});

describe("searching a vehicle", () => {
  const atLot = run(rt, [...getConsentTo(OWNER, VAN), V(id("loc.river_lot"))]);
  const searched = run(rt, [act("search_vehicle", VAN, by(OWNER))], {}, atLot);

  it("with the owner's consent turns up what is in it, and the police take it", () => {
    expect(held(searched, "item")).toMatchObject([{ data: { item: id("obj.glove"), inside: VAN, place: id("loc.river_lot") }, legalBasis: "consent", consentBy: OWNER }]);
    expect(searched.player.held.map((h) => h.what)).toEqual([id("obj.glove")]);
    noErrors(rt, searched);
  });

  it("finds it wherever the vehicle has got to, and only once", () => {
    const again = step(rt, searched, act("search_vehicle", VAN, by(OWNER)));
    expect(again.ok && again.result).toMatchObject({ evidence: [], notes: [{ code: "nothing_found" }] });
  });

  it("needs a basis: nobody's word is no consent", () => {
    const r = step(rt, run(rt, [V(id("loc.river_lot"))]), act("search_vehicle", VAN));
    expect(r.ok).toBe(false);
  });
});

describe("entering and searching a place", () => {
  it("under a warrant: first the court, then the trip", () => {
    const start = run(rt, [act("police_check", EMPLOYEE)], {}, footage);
    const known = { ...start, player: { ...start.player, knownEntities: [...start.player.knownEntities, HOME].sort() as never } };
    const asked = step(rt, known, act("enter_place", HOME, warrant(vanSeen)));
    expect(asked.ok && asked.result).toMatchObject({ awaiting: "court" });
    if (!asked.ok) return;
    // Asking took a quarter of an hour and went nowhere.
    expect(asked.state.player.clock).toBe(known.player.clock + 15);
    expect(asked.state.player.location).toBe(id("loc.main_street"));
    expect(asked.state.player.visited).not.toContain(HOME);
  });

  const raw = toyRaw();
  fileData(raw, "manifest.json").knownAtStart.push(HOME);
  twoPosts(raw);
  const open = toyRuntime(raw);
  const asked = run(open, [V(id("loc.main_street")), act("request_footage", id("src.main_st_camera"), { window: { from: -420, to: -400 } }), INBOX, act("police_vehicle_check", VAN)]);
  const about = Object.values(asked.player.evidence).map((e) => e.item);
  const seen = about.find((v) => v.data["plate"] === "TOY-001")!.id;

  it("is refused on records with no tie to it, and the answer says nothing else", () => {
    const s = run(open, [act("enter_place", HOME, warrant(seen)), INBOX], {}, asked);
    expect(requests(s).at(-1)!.notes).toEqual([{ code: "denied", by: "court", reason: "insufficient" }]);
    expect(offer(open, s, "enter_place")!.targets![0]!.bases).not.toContainEqual({ kind: "warrant", granted: true });
  });

  it("is granted on records about who lives there, and stays good for going in and for a search", () => {
    const s = run(open, [...POSTS]);
    expect(postsIn(s).length).toBeGreaterThanOrEqual(2);
    const got = run(open, [act("enter_place", HOME, warrant(...postsIn(s).slice(0, 2))), INBOX], {}, s);
    expect(requests(got).at(-1)!.notes).toEqual([{ code: "granted", by: "court", standing: true }]);
    expect(got.player.visited).not.toContain(HOME);
    const bases = (action: string) => offer(open, got, action)!.targets!.find((t) => t.id === HOME)!.bases;
    for (const action of ["enter_place", "search_place"]) expect(bases(action)).toContainEqual({ kind: "warrant", granted: true });
    const inside = run(open, [act("search_place", HOME, warrant())], {}, got);
    expect(held(inside, "item")).toHaveLength(1);
    noErrors(open, inside);
  });

  const granted: GameState = { ...asked, player: { ...asked.player, authorities: [{ subsystem: "physical" as never, target: HOME as never, basis: "warrant", at: asked.player.clock, seq: 0 }] } };

  it("once granted, going in shows who is there and the signs; a search takes what was hidden", () => {
    expect(offer(open, granted, "enter_place")!.targets!.find((t) => t.id === HOME)!.bases).toContainEqual({ kind: "warrant", granted: true });
    const s = run(open, [act("enter_place", HOME, warrant())], {}, granted);
    expect(held(s).map((v) => v.subtype).sort()).toEqual(["person", "scene"]);
    expect(held(s, "scene")[0]!.data["signs"]).toMatch(/Muddy shoes/);
    expect(s.player.found.map((f) => f.who)).toEqual([EMPLOYEE]);
    expect(s.player.knownEntities).not.toContain(id("obj.spare_key"));
    // The same signs aren't recorded twice.
    const then = run(open, [act("search_place", HOME, warrant())], {}, s);
    expect(held(then, "scene")).toHaveLength(1);
    expect(held(then, "item")).toMatchObject([{ data: { item: id("obj.spare_key"), condition: "Under the socks in the top drawer" } }]);
    noErrors(open, then);
  });
});

describe("emergencies", () => {
  const raw = toyRaw();
  const m = fileData(raw, "manifest.json");
  m.knownAtStart.push(HOME, id("loc.boat_shed"), id("char.neighbor"));
  m.exigency = [{ subject: id("char.neighbor") }];
  // Whoever is in danger is in the boat shed, which nobody knows yet.
  fileData(raw, "world/characters.json").characters[2].initialLocation = id("loc.boat_shed");
  const open = toyRuntime(raw);
  const urgent = (...citations: string[]) => ({ authorization: "exigent", citations });

  it("take a record connected to the place; none, or a plain lookup, won't do", () => {
    const s = run(open, [act("registration_lookup", VAN, { target: undefined, query: { plate: "TOY-001" } })]);
    const lookup = Object.values(s.player.evidence).find((e) => e.item.subtype === "registration")!.item.id;
    for (const cites of [urgent(), urgent(lookup)]) {
      const r = step(open, s, act("enter_place", id("loc.boat_shed"), cites));
      expect(!r.ok && r.errors.join()).toMatch(/at least 1 record connected to the place/);
    }
  });

  it("work at once, and hold up when the person in danger is really there", () => {
    const lot = run(open, [V(id("loc.river_lot")), act("search_place", id("loc.river_lot"))]);
    const search = run(open, [act("area_search", id("loc.river_bank"), { query: { unit: "ground_team", hours: "8" } }), INBOX], {}, lot);
    const cite = Object.values(search.player.evidence).find((e) => e.item.category === "search_ops")!.item.id;
    const s = run(open, [act("enter_place", id("loc.boat_shed"), urgent(cite))], {}, search);
    expect(s.player.found.map((f) => f.who)).toEqual([id("char.neighbor")]);
    expect(Object.values(s.world.improperRequests)).toEqual([]);
    noErrors(open, s);
  });

  it("with nobody in danger there, work too, but prove nothing, and the player isn't told", () => {
    const s = run(open, [...POSTS]);
    const r = run(open, [act("enter_place", HOME, urgent(postsIn(s)[0]!))], {}, s);
    expect(Object.values(r.world.improperRequests)).toEqual(["unjustified_exigent"]);
    expect(held(r, "scene")).toHaveLength(1);
    expect(hiddenOf(r, held(r, "scene")[0]!.id).improper).toBe("unjustified_exigent");
    expect(JSON.stringify(r.player)).not.toMatch(/improper|unjustified/);
  });

  it("need no record where the player can see who is in danger: it is their own home", () => {
    const raw2 = toyRaw();
    const m2 = fileData(raw2, "manifest.json");
    m2.knownAtStart.push(HOME);
    m2.exigency = [{ subject: EMPLOYEE }];
    const own = toyRuntime(raw2);
    const s = run(own, [act("enter_place", HOME, urgent())]);
    expect(Object.values(s.world.improperRequests)).toEqual([]);
    expect(held(s, "scene")).toHaveLength(1);
  });
});

describe("taking things, samples and the lab", () => {
  it("takes a thing someone hands over, with what it says", () => {
    const s = run(rt, [V(id("loc.bakery")), ...getConsentTo(OWNER, id("obj.ledger")), act("collect_item", id("obj.ledger"), by(OWNER))]);
    const [item] = held(s, "item");
    expect(item).toMatchObject({ data: { contents: "Two months of rent marked as owed" } });
    expect(hiddenOf(s, item!.id).supports).toEqual([id("fact.owner_behind_on_rent")]);
    expect(offer(rt, s, "collect_item")?.targets?.map((t) => t.id) ?? []).not.toContain(id("obj.ledger"));
    noErrors(rt, s);
  });

  /** The glove in hand, and a sample from the employee, who agreed to it. */
  const raw = toyRaw();
  const [owner, employee] = fileData(raw, "world/characters.json").characters;
  employee.consentAuthority = [{ subsystem: "physical", sourceIds: [EMPLOYEE] }];
  owner.consentAuthority.push({ subsystem: "physical", sourceIds: [OWNER] });
  owner.links.push({ rel: "parent_of", to: EMPLOYEE });
  const lab = toyRuntime(raw);
  const sampleOf = (who: string): Command[] => [I(who), { type: "interview_ask", topic: "campaign:topic.consent_sample", press: false } as never, { type: "interview_end" }, act("reference_sample", who, by(who))];
  const ready = run(lab, [...getConsentTo(OWNER, VAN), act("search_vehicle", VAN, by(OWNER)), ...sampleOf(OWNER), ...sampleOf(EMPLOYEE)], {}, run(lab, [V(id("loc.river_lot"))]));
  const compare = (s: GameState, against: string) => run(lab, [act("lab_compare", id("obj.glove"), { against }), INBOX], {}, s);

  it("finds a match, and a close relative, and takes its time", () => {
    const match = compare(ready, EMPLOYEE);
    expect(match.player.clock - ready.player.clock).toBe(15 + 720);
    const result = held(match, "comparison")[0]!;
    expect(result.data).toMatchObject({ item: id("obj.glove"), against: EMPLOYEE, result: "match" });
    expect(hiddenOf(match, result.id).supports).toEqual([id("fact.employee_took_van")]);
    expect(held(compare(ready, OWNER), "comparison")[0]!.data["result"]).toBe("close_relative");
    noErrors(lab, match);
  });

  it("offers only what can be compared, and only what the police hold", () => {
    expect(offer(lab, ready, "lab_compare")!.targets).toEqual([expect.objectContaining({ id: id("obj.glove"), against: [EMPLOYEE, OWNER] })]);
    expect(offer(lab, run(lab, []), "lab_compare")).toBeUndefined();
    expect(step(lab, ready, act("lab_compare", id("obj.glove"), { against: id("char.neighbor") })).ok).toBe(false);
  });

  it("a result is no better than how the police got what they compared", () => {
    const tainted = { ...ready, world: { ...ready.world, improperRequests: { ...ready.world.improperRequests, [String(ready.player.held[0]!.seq)]: "no_authority" as const } } };
    const s = compare(tainted, EMPLOYEE);
    expect(hiddenOf(s, held(s, "comparison")[0]!.id).improper).toBe("no_authority");
    expect(JSON.stringify(s.player)).not.toMatch(/improper|no_authority|came_from/);
  });

  it("is the same every time", () => {
    expect(gameHash(compare(ready, EMPLOYEE))).toBe(gameHash(compare(ready, EMPLOYEE)));
  });
});

describe("a recovered phone", () => {
  const raw = toyRaw();
  fileData(raw, "world/entities.json").entities.find((e: { id: string }) => e.id === id("phone.employee")).links.push({ rel: "inside", to: VAN });
  const r8 = toyRuntime(raw);
  const s = run(r8, [V(id("loc.river_lot")), ...getConsentTo(OWNER, VAN), act("search_vehicle", VAN, by(OWNER))]);
  const PHONE = id("phone.employee");

  it("can be read once the police have it: calls and texts, from the phone itself", () => {
    expect(offer(rt, police, "read_phone")).toBeUndefined();
    expect(offer(r8, s, "read_phone")!.targets!.map((t) => t.id)).toEqual([PHONE]);
    const ok = { ...s, player: { ...s.player, consents: [...s.player.consents, { from: EMPLOYEE as never, source: PHONE as never, at: 0 }] } };
    // Far past what a phone company keeps of the wording.
    const read = run(r8, [act("read_phone", PHONE, { window: { from: -43200, to: 0 }, ...by(EMPLOYEE) })], {}, ok);
    const got = Object.values(read.player.evidence).map((e) => e.item).filter((v) => v.category === "phone");
    expect(got.length).toBeGreaterThan(0);
    for (const v of got) expect(v.source).toBe(PHONE);
    expect(got.some((v) => v.subtype === "message" && v.eventTime! < -14400 - read.player.clock && v.data["wording"] !== null)).toBe(true);
    noErrors(r8, read);
  });
});

describe("case-002 needs no code", () => {
  const { raw } = readCaseDir("cases/case-002");
  const rt2 = makeRuntime(bakeRaw(raw!));
  const two = (s: string) => `case-002:${s}`;

  it("a paint chip by the road matches the pickup", () => {
    const s = run(rt2, [act("search_place", two("loc.crossing"))]);
    expect(held(s, "item")[0]!.data["item"]).toBe(two("obj.paint_chip"));
    const sampled: GameState = { ...s, player: { ...s.player, knownEntities: [...s.player.knownEntities, two("veh.pickup")].sort() as never, held: [...s.player.held, { what: two("veh.pickup") as never, seq: 0 }] } };
    const result = run(rt2, [act("lab_compare", two("obj.paint_chip"), { against: two("veh.pickup") }), INBOX], {}, sampled);
    const v = held(result, "comparison")[0]!;
    expect(v.data["result"]).toBe("match");
    expect(hiddenOf(result, v.id).supports).toEqual([two("fact.pickup_struck_cyclist")]);
  });
});

describe("checks on case data", () => {
  it("a hidden thing has to be somewhere, and a vehicle is the only thing others are inside", () => {
    const raw = toyRaw();
    const things = fileData(raw, "world/physical.json").entities;
    delete things.find((e: { id: string }) => e.id === id("obj.spare_key")).initialLocation;
    things.find((e: { id: string }) => e.id === id("obj.glove")).links[0].to = id("loc.bakery");
    const errors = loadErrors(raw).map((e) => e.message).join("\n");
    expect(errors).toMatch(/give it an initialLocation/);
    expect(errors).toMatch(/"inside" links go to vehicle/);
    expect(() => loadRaw(raw)).toThrow();
  });
});
