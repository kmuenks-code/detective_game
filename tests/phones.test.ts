import { describe, expect, it } from "vitest";
import { validateRun } from "../compiler/validate/run";
import { PhoneLife, StoryLog, type Stay } from "../engine/generators/phone-life";
import type { BakedCase } from "../engine/bake/bake";
import { placementsOf } from "../engine/model/event-types";
import { makeTravelTime } from "../engine/model/travel";
import type { Command } from "../engine/runtime/commands";
import { fromSave, gameHash, step, toSave, type GameState } from "../engine/runtime/game";
import { Session } from "../engine/session";
import { bakeRaw, by, fileData, getConsent, loadErrors, run, toyRaw, toyRuntime, V, WAIT, requests } from "./helpers";

/** Phone records, location data and the ordinary phone life behind them, on the toy case. */

const id = (s: string) => `case-000:${s}`;
const OWNER = id("char.owner");
const EMPLOYEE = id("char.employee");
const [P_OWNER, P_EMPLOYEE, P_NEIGHBOR] = [id("phone.owner"), id("phone.employee"), id("phone.neighbor")];
const HOME = id("loc.employee_home");
const DAY = 1440;
const INBOX: Command = { type: "wait", until: "inbox" };
const act = (action: string, extra: object): Command => ({ type: "act", action: `campaign:act.${action}`, citations: [], ...extra }) as never;
const numbersOf = (who: string) => act("numbers_of", { target: who });
const WEEK = { from: -7 * DAY, to: -1 };
const held = (s: GameState, category: string, subtype?: string) =>
  Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.category === category && (subtype === undefined || v.subtype === subtype));

const rt = toyRuntime();
const b = rt.baked;
const logOf = (c: BakedCase, now = 0) => new StoryLog(c, c.events.filter((e) => e.t <= now));

it("a case has one phone_life: a second would go unread", () => {
  const raw = toyRaw();
  const { generators } = fileData(raw, "generators/phones.json");
  generators.push({ ...generators[0], id: "case-000:gen.more_phones" });
  expect(loadErrors(raw).map((e) => `${e.path}: ${e.message}`)).toEqual([expect.stringMatching(/^generators\[1\]\.type: The case already has a phone_life/)]);
});

describe("ordinary phone life", () => {
  const seeds = ["case-000", "s1", "s2", "s3"].map((seed) => bakeRaw(toyRaw(), { seed }));
  /** The case's own phones, and a sample of everyone else's. */
  const sample = (c: BakedCase) => PhoneLife.of(c).allPhones().filter((p, i) => !p.includes(".gen.") || i % 25 === 0);

  it("is the same whatever was asked before, and however the time is cut up", () => {
    const fresh = () => PhoneLife.of({ ...b });
    const whole = fresh().talk(P_OWNER, -10 * DAY, 0, logOf(b));
    expect(whole.length).toBeGreaterThan(20);
    const other = fresh();
    for (const p of sample(b).reverse()) other.talk(p, -3 * DAY, 0, logOf(b));
    const parts = [other.talk(P_OWNER, -4 * DAY, 0, logOf(b)), other.talk(P_OWNER, -10 * DAY, -4 * DAY - 1, logOf(b))];
    expect([...parts[1]!, ...parts[0]!]).toEqual(whole);
    const at = (stays: Stay[], t: number) => stays.find((s) => s.from <= t && t <= s.to)?.area;
    const week = other.stays(P_OWNER, -7 * DAY, 0, logOf(b));
    for (let t = -2 * DAY; t < 0; t += 37) expect(at(other.stays(P_OWNER, t - 60, t + 60, logOf(b)), t)).toBe(at(week, t));
  });

  it("gives both phones of a call the same call", () => {
    for (const c of seeds) {
      const life = PhoneLife.of(c);
      for (const p of sample(c)) {
        for (const e of life.talk(p, -5 * DAY, 0, logOf(c))) {
          const other = e.actors.find((a) => a !== p)!;
          expect(life.talk(other, e.t, e.t, logOf(c))).toContainEqual(e);
        }
      }
    }
  });

  it("never has a phone in two areas at once, nor moving faster than people travel", () => {
    for (const c of seeds) {
      const life = PhoneLife.of(c);
      const travel = makeTravelTime(c.travel, c.worldRules.travel.defaultMinutes);
      const inArea = (area: string) => [...life.towerOf].filter(([, t]) => t === area).map(([place]) => place);
      for (const p of sample(c)) {
        const stays = life.stays(p, -7 * DAY, 0, logOf(c));
        stays.slice(1).forEach((s, i) => {
          const prev = stays[i]!;
          if (prev.area === s.area) return expect(s.from, `${p} at ${s.from}`).toBeGreaterThanOrEqual(prev.to);
          const least = Math.min(...inArea(prev.area).flatMap((x) => inArea(s.area).map((y) => travel(x, y))));
          expect(s.from - prev.to, `${p}: ${prev.area} until ${prev.to}, ${s.area} from ${s.from}`).toBeGreaterThanOrEqual(least);
        });
      }
    }
  });

  it("puts a phone wherever the story has it", () => {
    for (const c of seeds) {
      const life = PhoneLife.of(c);
      const story = c.events.filter((e) => !c.generatedBy.has(e.id) && !c.derivedBy.has(e.id) && e.t >= -2 * DAY && e.t <= 0);
      let checked = 0;
      for (const e of story) {
        for (const p of placementsOf(c.vocabulary, e).filter((x) => x.entity.includes(":phone."))) {
          const there = life.stays(p.entity, p.t, p.t, logOf(c)).map((s) => s.area);
          expect(there, `${p.entity} in ${e.id}`).toContain(life.towerOf.get(p.location));
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(5);
    }
  });

  it("from T0 on, nobody of the case is on the phone", () => {
    const life = PhoneLife.of(b);
    const later = [P_OWNER, P_EMPLOYEE].flatMap((p) => life.talk(p, 0, 2 * DAY - 1, logOf(b)));
    expect(later.length).toBeGreaterThan(0);
    expect(later.filter((e) => e.type === "call" && e.payload["answered"])).toEqual([]);
  });

  it("a phone that is off sends and answers nothing, and is nowhere", () => {
    const raw = toyRaw();
    fileData(raw, "truth/events.json").events.push({ id: id("evt.owner_off"), t: -3 * DAY, type: "phone_off", actors: [P_OWNER], location: id("loc.bakery"), tags: ["core"] });
    const c = bakeRaw(raw);
    const life = PhoneLife.of(c);
    const talk = life.talk(P_OWNER, -3 * DAY, 0, logOf(c));
    expect(talk.length).toBeGreaterThan(0);
    expect(talk.filter((e) => e.actors[0] === P_OWNER)).toEqual([]);
    expect(talk.filter((e) => e.payload["answered"])).toEqual([]);
    expect(life.stays(P_OWNER, -3 * DAY + 1, 0, logOf(c))).toEqual([]);
  });

  it("shows no contact between two people of the case unless the case lists them", () => {
    const life = PhoneLife.of(b);
    const contactsOf = (p: string) => new Set(life.talk(p, -30 * DAY, 0, logOf(b)).flatMap((e) => e.actors));
    expect(contactsOf(P_OWNER).has(P_EMPLOYEE as never)).toBe(true);
    expect(contactsOf(P_NEIGHBOR).has(P_OWNER as never)).toBe(false);
    expect(contactsOf(P_NEIGHBOR).has(P_EMPLOYEE as never)).toBe(false);
  });
});

describe("numbers", () => {
  it("every adult and business has a phone, every phone a number of its own", () => {
    const phones = [...b.entities.values()].filter((e) => e.kind === "phone");
    const numbers = phones.map((p) => p.attrs["number"]);
    expect(numbers.every((n) => typeof n === "string" && /^555-\d{4}$/.test(n))).toBe(true);
    expect(new Set(numbers).size).toBe(numbers.length);
    const owners = new Set(phones.flatMap((p) => p.links.map((l) => l.to as string)));
    for (const e of b.entities.values()) if (e.kind === "organization" || e.kind === "character") expect(owners.has(e.id), e.id).toBe(true);
  });

  it("lists someone's numbers, and whose a number is, without either counting as grounds", () => {
    const s = run(rt, [numbersOf(EMPLOYEE), act("number_lookup", { query: { number: "5550101" } })]);
    expect(held(s, "phone").map((v) => v.data)).toEqual([
      { number: "555-0100", line: "personal", subscriber: EMPLOYEE, user: null },
      { number: "555-0101", line: "personal", subscriber: OWNER, user: null },
    ]);
    expect(s.player.knownEntities).toEqual(expect.arrayContaining([P_OWNER, P_EMPLOYEE]));
    const asked = { ...s, player: { ...s.player } };
    const denied = run(rt, [act("request_call_records", { target: P_EMPLOYEE, window: WEEK, authorization: "subpoena", citations: held(s, "phone").map((v) => v.id) }), INBOX], {}, asked);
    expect(requests(denied).at(-1)!.notes).toMatchObject([{ code: "denied" }]);
  });

  it("asks for a narrower number when too many match", () => {
    const r = step(rt, run(rt, []), act("number_lookup", { query: { number: "555-0*" } }));
    expect(r.ok && r.result?.notes).toMatchObject([{ code: "too_many_matches" }]);
  });
});

describe("requests", () => {
  const known = run(rt, [numbersOf(OWNER), numbersOf(EMPLOYEE), V(id("loc.bakery")), ...getConsent(OWNER, P_OWNER)]);
  const calls = (w = WEEK) => act("request_call_records", { target: P_OWNER, window: w, ...by(OWNER) });
  const texts = (w = WEEK) => act("request_texts", { target: P_OWNER, window: w, ...by(OWNER) });
  const places = (w = WEEK) => act("request_phone_locations", { target: P_OWNER, window: w, ...by(OWNER) });

  it("people agree for their own phone when the case says so; others decline, in the open", () => {
    expect(known.player.consents).toMatchObject([{ from: OWNER, source: P_OWNER }]);
    expect(run(rt, getConsent(EMPLOYEE, P_EMPLOYEE), {}, known).player.consents).toHaveLength(1);
  });

  it("the order they are made in changes no record", () => {
    const data = (s: GameState) => ["phone", "location_data"].map((c) => held(s, c).map((v) => JSON.stringify([v.subtype, v.eventTime, v.data])).sort());
    const a = run(rt, [calls(), INBOX, texts(), INBOX, places(), INBOX], {}, known);
    const c = run(rt, [places(), INBOX, texts({ from: -2 * DAY, to: -1 }), INBOX, texts(), INBOX, calls(), INBOX], {}, known);
    expect(data(a)[0]!.length).toBeGreaterThan(20);
    expect(new Set(data(c)[0])).toEqual(new Set(data(a)[0]));
    expect(data(c)[1]).toEqual(data(a)[1]);
    expect(validateRun(b, a)).toEqual([]);
    expect(validateRun(b, c)).toEqual([]);
  });

  it("are the same after saving and loading halfway", () => {
    const half = run(rt, [calls()], {}, known);
    const saved = JSON.parse(JSON.stringify(toSave(rt, half)));
    const back = fromSave(rt, saved);
    const rest = [INBOX, places(), INBOX];
    expect(gameHash(run(rt, rest, {}, back))).toBe(gameHash(run(rt, rest, {}, half)));
  });

  it("call records give numbers, never names; asking again adds no second copy to the log", () => {
    const s = run(rt, [calls(), INBOX], {}, known);
    const again = run(rt, [calls(), INBOX], {}, s);
    expect(again.world.ordinaryEvents.length).toBe(s.world.ordinaryEvents.length);
    const call = held(s, "phone", "call");
    expect(call.length).toBeGreaterThan(0);
    for (const v of call) expect([v.characters, v.locations]).toEqual([[], []]);
    const strangers = s.player.knownEntities.filter((e) => e.includes(".gen."));
    expect(strangers).toEqual(known.player.knownEntities.filter((e) => e.includes(".gen.")));
  });

  it("a number in a record turns into a name once the player has looked it up", () => {
    const session = (g: GameState) => new Session(rt, g);
    const before = run(rt, [numbersOf(OWNER), V(id("loc.bakery")), ...getConsent(OWNER, P_OWNER), calls(), INBOX]);
    const view = held(before, "phone", "text").find((v) => Object.values(v.data).includes("555-0100"))!;
    expect(session(before).summary(view)).toMatch(/555-0101 \(Toy Owner\)/);
    expect(session(before).summary(view)).not.toMatch(/Toy Employee/);
    const after = session(run(rt, [act("number_lookup", { query: { number: "555-0100" } })], {}, before));
    expect(after.summary(view)).toMatch(/555-0100 \(Toy Employee\)/);
    const column = (view.data["from"] as string) === "555-0100" ? "from" : "to";
    expect(after.query({ fields: [{ key: column, op: "eq", value: "555-0100" }] } as never).rows.map((r) => r.id)).toContain(view.id);
  });

  it("the wording of texts is gone after ten days, the fact of them isn't", () => {
    const month = { from: -30 * DAY, to: -1 };
    const s = run(rt, [texts(month), INBOX, calls(month), INBOX], {}, known);
    const asked = known.player.clock;
    const oldest = (subtype: string) => Math.min(...held(s, "phone", subtype).map((v) => v.eventTime!));
    expect(oldest("message")).toBeGreaterThanOrEqual(asked - 10 * DAY);
    expect(oldest("text")).toBeLessThan(-15 * DAY);
    expect(requests(s).flatMap((i) => i.notes.map((n) => n.code))).toContain("overwritten");
    expect(held(s, "phone", "message").every((v) => typeof v.data["wording"] === "string")).toBe(true);
  });

  it("a deleted thread comes back as missing, and only from the phone it was deleted on", () => {
    const raw = toyRaw();
    fileData(raw, "truth/events.json").events.push(
      { id: id("evt.a_text"), t: -200, type: "text", actors: [P_EMPLOYEE, P_OWNER], payload: { content: "Toy words" }, tags: ["core"] },
      { id: id("evt.wipe"), t: -100, type: "messages_deleted", actors: [P_OWNER], payload: { thread_with: P_EMPLOYEE }, tags: ["core"] },
    );
    const game = toyRuntime(raw);
    const s = run(game, [numbersOf(OWNER), V(id("loc.bakery")), ...getConsent(OWNER, P_OWNER), texts(), INBOX]);
    const withEmployee = held(s, "phone", "message").filter((v) => [v.data["from"], v.data["to"]].includes("555-0100"));
    expect(withEmployee.length).toBeGreaterThan(0);
    for (const v of withEmployee) expect(v.data).toMatchObject({ wording: null, state: "deleted" });
    expect(JSON.stringify(s.player)).not.toContain("Toy words");
    expect(validateRun(game.baked, s)).toEqual([]);
  });

  it("a ping gives the area only: a home in it is never mentioned", () => {
    const urgent = act("ping_phone", { target: P_EMPLOYEE, authorization: "exigent" });
    const s = run(rt, [urgent, INBOX], {}, known);
    const [ping] = held(s, "location_data", "ping");
    expect(ping!.data).toMatchObject({ phone: "555-0100", state: "on" });
    expect(s.player.knownEntities).toContain(ping!.data["area"]);
    const all = run(rt, [act("ping_phone", { target: P_EMPLOYEE, authorization: "exigent" }), INBOX, WAIT(600), urgent, INBOX], {}, known);
    expect(all.player.knownEntities).not.toContain(HOME);
    expect(JSON.stringify(all.player)).not.toContain(HOME);
  });

  it("an emergency ping is proper only for someone in danger, and the player isn't told which it was", () => {
    const improper = (danger?: string) => {
      const raw = toyRaw();
      if (danger) fileData(raw, "manifest.json").exigency = [{ subject: danger }];
      const game = toyRuntime(raw);
      const s = run(game, [numbersOf(EMPLOYEE), act("ping_phone", { target: P_EMPLOYEE, authorization: "exigent" }), INBOX]);
      const [ping] = held(s, "location_data", "ping");
      expect(JSON.stringify(s.player)).not.toMatch(/improper|unjustified/);
      return s.world.evidenceProvenance[ping!.id]!.improper;
    };
    expect(improper(EMPLOYEE)).toBeUndefined();
    expect(improper(OWNER)).toBe("unjustified_exigent");
    expect(improper()).toBe("unjustified_exigent");
  });
});

describe("loading", () => {
  it("every place needs a tower, and the tower has to be one", () => {
    const raw = toyRaw();
    const list = fileData(raw, "world/entities.json").entities as { id: string; links?: { rel: string; to: string }[] }[];
    delete list.find((e) => e.id === id("loc.bakery"))!.links;
    list.find((e) => e.id === id("loc.river_lot"))!.links = [{ rel: "served_by", to: id("src.bakery_camera") }];
    const errors = loadErrors(raw);
    expect(errors.map((e) => e.message).join("\n")).toMatch(/needs to know which cell tower serves this place/);
    expect(errors.map((e) => e.message).join("\n")).toMatch(/must name a cell tower; case-000:src\.bakery_camera isn't one/);
  });

  it("a call needs two phones", () => {
    const raw = toyRaw();
    fileData(raw, "truth/events.json").events.push({ id: id("evt.half_call"), t: -60, type: "call", actors: [P_OWNER], tags: ["core"] });
    const errors = loadErrors(raw);
    expect(errors.map((e) => e.message)).toContainEqual(expect.stringMatching(/need exactly 2 phones/));
  });
});
