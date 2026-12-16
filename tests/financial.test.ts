import { describe, expect, it } from "vitest";
import { validateRun } from "../compiler/validate/run";
import { validateBaked } from "../compiler/validate";
import type { BakedCase } from "../engine/bake/bake";
import { PhoneLife, StoryLog } from "../engine/generators/phone-life";
import { Spending } from "../engine/generators/spending";
import { clockAt, parseT0Calendar } from "../engine/model/calendar";
import type { Character } from "../engine/model/character";
import type { EvidenceView } from "../engine/model/evidence";
import { moneyText } from "../engine/query/render";
import type { Command } from "../engine/runtime/commands";
import { fromSave, gameHash, toSave, type GameState } from "../engine/runtime/game";
import { Session } from "../engine/session";
import { bakeRaw, fileData, loadErrors, run, toyRaw, toyRuntime, V, WAIT, requests } from "./helpers";

/** Bank records and the ordinary spending behind them, on the toy case. */

const id = (s: string) => `case-000:${s}`;
const [OWNER, EMPLOYEE, NEIGHBOR, BAKERY] = [id("char.owner"), id("char.employee"), id("char.neighbor"), id("org.bakery")];
const DAY = 1440;
const INBOX: Command = { type: "wait", until: "inbox" };
/** The court's answer, then the records. */
const GRANTED = [INBOX, INBOX];
const act = (action: string, extra: object): Command => ({ type: "act", action: `campaign:act.${action}`, citations: [], ...extra }) as never;
const held = (s: GameState, subtype: string) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.category === "financial" && v.subtype === subtype);
const MONTHS = { from: -60 * DAY, to: -1 };

const rt = toyRuntime();
const b = rt.baked;
const logOf = (c: BakedCase, now = 0) => new StoryLog(c, c.events.filter((e) => e.t <= now));
/** The case's people and businesses, and a sample of everyone else. */
const sample = (c: BakedCase) => [...c.entities.values()].filter((e) => e.kind === "character" || e.kind === "organization").map((e) => e.id as string).sort().filter((x, i) => !x.includes(".gen.") || i % 40 === 0);

describe("accounts", () => {
  it("every adult and organization has them, whoever they are", () => {
    const of = new Map<string, string[]>();
    for (const e of b.entities.values()) if (e.kind === "account") of.set(e.links[0]!.to, [...(of.get(e.links[0]!.to) ?? []), String(e.attrs["type"])]);
    for (const e of b.entities.values()) {
      if (e.kind === "organization") expect(of.get(e.id), e.id).toEqual(["business"]);
      if (e.kind === "character" && (e as Character).profile.age >= 18) expect(of.get(e.id)?.filter((t) => t !== "credit_card").sort(), e.id).toEqual(["checking", "savings"]);
    }
  });

  it("keeps what the case wrote, and shares none of its endings", () => {
    expect(b.entities.get(id("acct.bakery"))!.attrs).toMatchObject({ type: "business", ending: "0001", balance: 412.5 });
    expect(b.entities.get(id("acct.employee_savings"))!.attrs["ending"]).toMatch(/^\d{4}$/);
    const all = [...b.entities.values()].filter((e) => e.kind === "account");
    const background = new Set(b.generatedEntities.map((e) => e.id as string));
    for (const a of all.filter((e) => !background.has(e.links[0]!.to))) expect(all.filter((x) => x.attrs["ending"] === a.attrs["ending"]), a.id).toHaveLength(1);
  });

  it("two accounts of one type in one name, and an unknown kind of shop, are load errors", () => {
    const raw = toyRaw();
    const { entities } = fileData(raw, "world/town.json");
    entities.push({ id: id("acct.second"), kind: "account", attrs: { type: "checking" }, links: [{ rel: "held_by", to: EMPLOYEE }] });
    entities.find((e: { id: string }) => e.id === id("org.hill_diner")).attrs.sells = "hats";
    const errors = loadErrors(raw).map((e) => e.message);
    expect(errors).toEqual(expect.arrayContaining([expect.stringMatching(/already has an account of this type/), expect.stringMatching(/has no "hats"/)]));
  });
});

describe("ordinary spending", () => {
  const seeds = ["case-000", "s1", "s2"].map((seed) => bakeRaw(toyRaw(), { seed }));

  it("is the same whatever was asked before, and however the time is cut up", () => {
    const fresh = () => Spending.of({ ...b });
    for (const who of [OWNER, NEIGHBOR, BAKERY]) {
      const whole = fresh().of(who, -30 * DAY, 0, logOf(b));
      expect(whole.length, who).toBeGreaterThan(8);
      const other = fresh();
      for (const p of sample(b).reverse()) other.of(p, -3 * DAY, 0, logOf(b));
      const late = other.of(who, -9 * DAY, 0, logOf(b));
      expect([...other.of(who, -30 * DAY, -9 * DAY - 1, logOf(b)), ...late]).toEqual(whole);
    }
  });

  it("puts every purchase in the area the phone was in, at a shop no camera covers", () => {
    for (const c of seeds) {
      const life = PhoneLife.of(c);
      const watched = new Set([...c.entities.values()].filter((e) => e.attrs["sourceType"] === "cctv").flatMap((e) => e.links.map((l) => l.to as string)));
      let seen = 0;
      for (const who of sample(c).filter((x) => x.includes(":char."))) {
        for (const e of Spending.of(c).of(who, -20 * DAY, 2 * DAY, logOf(c))) {
          if (e.location === undefined) continue;
          seen++;
          expect(watched.has(e.location), e.id).toBe(false);
          expect(e.payload["merchant"], e.id).not.toBe(id("org.watched_shop"));
          const areas = life.stays(life.phoneOf(who)!, e.t, e.t, logOf(c)).map((s) => s.area);
          expect(areas, e.id).toContain(life.towerOf.get(e.location));
          expect(life.onShift(who, e.t), e.id).toBe(false);
        }
      }
      expect(seen).toBeGreaterThan(40);
    }
  });

  it("from T0 on, the case's people and businesses have only what comes and goes by itself", () => {
    for (const c of seeds) {
      for (const who of [OWNER, EMPLOYEE, NEIGHBOR, BAKERY]) {
        for (const e of Spending.of(c).of(who, 0, 2 * DAY, logOf(c))) expect(e.payload["automatic"], e.id).toBe(true);
      }
    }
  });

  it("the dead buy nothing, nor does someone whose phone is off, and a bill can be left out", () => {
    const raw = toyRaw();
    fileData(raw, "truth/events.json").events.push({ id: id("evt.neighbor_off"), t: -9 * DAY, type: "phone_off", actors: [id("phone.neighbor")], location: id("loc.main_street"), tags: ["core"] });
    const c = bakeRaw(raw);
    const bought = (x: BakedCase) => Spending.of(x).of(NEIGHBOR, -9 * DAY + 1, -5 * DAY, logOf(x)).filter((e) => e.type === "card_transaction");
    expect(bought(c)).toEqual([]);
    expect(Spending.of(b).of(BAKERY, -90 * DAY, 0, logOf(b)).some((e) => e.payload["other"] === "Rent or mortgage")).toBe(false);
    const wrong = toyRaw();
    fileData(wrong, "generators/money.json").generators[0].without[0].payee = "Nobody";
    expect(loadErrors(wrong).map((e) => e.message)).toEqual([expect.stringMatching(/No ordinary bill goes to "Nobody"/)]);
  });

  it("cards can go unused from some day on, while bills are still paid", () => {
    const raw = toyRaw();
    fileData(raw, "generators/money.json").generators[0].unused = [{ who: OWNER, from: "D-40 00:00" }];
    const c = bakeRaw(raw);
    const after = Spending.of(c).of(OWNER, -39 * DAY, 0, logOf(c));
    expect(after.length).toBeGreaterThan(0);
    expect(after.filter((e) => e.payload["automatic"] !== true)).toEqual([]);
    expect(Spending.of(c).of(OWNER, -70 * DAY, -41 * DAY, logOf(c))).toEqual(Spending.of(b).of(OWNER, -70 * DAY, -41 * DAY, logOf(b)));
  });

  it("nothing moves on savings, and a business pays in cash only while its bank is open", () => {
    const anchor = parseT0Calendar(b.manifest.t0Calendar!);
    for (const who of sample(b)) {
      for (const e of Spending.of(b).of(who, -60 * DAY, 2 * DAY, logOf(b))) {
        expect(b.entities.get(e.actors[0]!)!.attrs["type"], e.id).not.toBe("savings");
        if (e.type !== "cash_deposit") continue;
        const at = clockAt(e.t, anchor);
        expect(at.weekday >= 1 && at.weekday <= 5 && at.hour >= 9 && at.hour < 17, e.id).toBe(true);
      }
    }
  });
});

describe("requests", () => {
  /** The neighbor's bus ticket, and the bakery's van on a street camera. */
  const ready = run(rt, [
    act("find_person", { query: { name: "Toy Neighbor" } }),
    act("check_tickets", { target: NEIGHBOR }),
    V(id("loc.main_street")),
    act("request_footage", { target: id("src.main_st_camera"), window: { from: -412, to: -405 } }),
    INBOX,
  ]);
  const ids = (s: GameState, wanted: (v: EvidenceView) => boolean) => Object.values(s.player.evidence).map((e) => e.item).filter(wanted).map((v) => v.id as string);
  const ask = (s: GameState, who: string, window = MONTHS, citations: readonly string[] = ids(s, (v) => v.category === "travel")) => act("request_financial_records", { target: who, window, authorization: "subpoena", citations });
  const asked = run(rt, [ask(ready, NEIGHBOR), ...GRANTED], {}, ready);

  it("a ticket in someone's name is grounds for their bank records: every account, and what went through it", () => {
    expect(held(asked, "account").map((v) => v.data["type"])).toEqual(expect.arrayContaining(["checking", "savings"]));
    const moves = held(asked, "transaction");
    expect(moves.length).toBeGreaterThan(10);
    expect(moves.every((v) => v.eventTime! >= MONTHS.from && v.eventTime! <= MONTHS.to)).toBe(true);
    const savings = held(asked, "account").find((v) => v.data["type"] === "savings")!;
    expect(savings.data["lastUsed"]).toBeNull();
    expect(validateRun(b, asked)).toEqual([]);
  });

  it("without grounds the court refuses, and there are no records", () => {
    const s = run(rt, [ask(ready, NEIGHBOR, MONTHS, []), INBOX], {}, ready);
    expect(requests(s).at(-1)!.notes).toMatchObject([{ code: "denied" }]);
    expect([held(s, "account"), held(s, "transaction")]).toEqual([[], []]);
  });

  it("shops on a record become known, and so do their places", () => {
    const inPerson = held(asked, "transaction").filter((v) => v.locations.length > 0);
    expect(inPerson.length).toBeGreaterThan(0);
    for (const v of inPerson) expect(asked.player.knownEntities).toEqual(expect.arrayContaining([v.data["party"], ...v.locations]));
  });

  it("the order they are made in, and asking twice, changes no record", () => {
    const data = (s: GameState, who: string) => held(s, "transaction").filter((v) => v.data["holder"] === who).map((v) => JSON.stringify([v.eventTime, v.data])).sort();
    const week = { from: -7 * DAY, to: -1 };
    const [one, two] = [ask(ready, NEIGHBOR), ask(ready, NEIGHBOR, week)];
    const a = run(rt, [one, ...GRANTED, two, ...GRANTED], {}, ready);
    const c = run(rt, [two, ...GRANTED, one, ...GRANTED], {}, ready);
    expect(data(a, NEIGHBOR)).toEqual(data(c, NEIGHBOR));
    expect(new Set(data(a, NEIGHBOR))).toEqual(new Set(data(asked, NEIGHBOR)));
    expect(new Set(a.world.ordinaryEvents.map((e) => e.id)).size).toBe(a.world.ordinaryEvents.length);
  });

  it("are the same after saving and loading halfway", () => {
    const half = run(rt, [ask(ready, NEIGHBOR)], {}, ready);
    const back = fromSave(rt, JSON.parse(JSON.stringify(toSave(rt, half))));
    expect(gameHash(run(rt, [...GRANTED, WAIT(30)], {}, back))).toBe(gameHash(run(rt, [...GRANTED, WAIT(30)], {}, half)));
  });

  it("shows the story's own lines, with the facts they prove", () => {
    const van = ids(ready, (v) => v.data["plate"] === "TOY-001");
    expect(van).toHaveLength(1);
    const out = run(rt, [ask(ready, BAKERY, { from: -100 * DAY, to: -1 }, van), ...GRANTED], {}, ready);
    const fee = held(out, "transaction").find((v) => String(v.data["memo"]).startsWith("Late fee"));
    expect(fee!.data).toMatchObject({ holder: BAKERY, account: "0001", kind: "transfer", party: "Landlord", amount: -60 });
    expect(out.world.evidenceProvenance[fee!.id]!.derivedFrom).toEqual([id("evt.bakery_late_fee")]);
  });

  it("read as money, and lead from the digits on one record to the other", () => {
    expect([moneyText(1234.5), moneyText(-31.4), moneyText(0), moneyText(1000000)]).toEqual(["$1,234.50", "−$31.40", "$0.00", "$1,000,000.00"]);
    const session = new Session(rt, asked);
    const checking = held(asked, "account").find((v) => v.data["type"] === "checking")!;
    expect(session.summary(checking)).toMatch(/In the name of: Toy Neighbor · Account: ••\d{4} · Type: checking · Balance: −?\$/);
    const digits = String(checking.data["account"]);
    const rows = session.query({ fields: [{ key: "account", op: "eq", value: digits }] } as never).rows;
    expect(rows.length).toBe(held(asked, "transaction").filter((v) => v.data["account"] === digits).length + 1);
    const page = session.personPage(NEIGHBOR)!;
    const field = page.sections.flatMap((x) => x.fields).find((f) => f.id === "accounts")!;
    expect(field.values.map((v) => v.text)).toEqual(expect.arrayContaining([expect.stringMatching(/^savings, ••\d{4}, \$/)]));
  });
});

describe("validators", () => {
  it("the toy case is clean", () => {
    expect(validateBaked(b).filter((f) => f.severity === "error")).toEqual([]);
  });

  it("a card paid in person while its holder is somewhere else is an error, unless the log says who paid", () => {
    const raw = toyRaw();
    const { events } = fileData(raw, "truth/money.json");
    const charge = { id: id("evt.impossible"), t: -408, type: "card_transaction", actors: [id("acct.employee")], location: id("loc.hill_diner"), payload: { merchant: id("org.hill_diner"), amount: 5 }, tags: ["core"] };
    events.push(charge);
    expect(validateBaked(bakeRaw(raw)).filter((f) => f.check === "accounts").map((f) => f.message)).toEqual([expect.stringMatching(/Toy Employee|char\.employee/)]);
    charge.actors = [id("acct.employee"), NEIGHBOR];
    charge.t = -300;
    expect(validateBaked(bakeRaw(raw)).filter((f) => f.check === "accounts")).toEqual([]);
  });
});
