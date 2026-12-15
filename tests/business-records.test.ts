import { describe, expect, it } from "vitest";
import { checkCase, loadAndBake } from "../compiler/check-case";
import type { BakedCase } from "../engine/bake/bake";
import type { RawCaseFiles } from "../engine/load/case-package";
import { isGeneratedId } from "../engine/model/ids";
import type { Command } from "../engine/runtime/commands";
import { makeRuntime, step, type GameState, type Runtime } from "../engine/runtime/game";
import { involvement } from "../engine/query/run";
import { knownContext } from "../engine/runtime/known";
import { RECORD_KINDS } from "../engine/subsystems/business-records.vocab";
import { bakeRaw, by, fileData, getConsent, loadErrors, readScript, run, toyRaw, toyRuntime, V } from "./helpers";

/** Business records, access logs, finding people by name, and the workplace generators. */

const id = (s: string) => `case-000:${s}`;
const OWNER = id("char.owner");
const EMPLOYEE = id("char.employee");
const NEIGHBOR = id("char.neighbor");
const BOOKS = id("src.bakery_books");
const ALARM = id("src.bakery_alarm");
const INBOX: Command = { type: "wait", until: "inbox" };
const held = (s: GameState, category: string) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.category === category);
const EVENTS = "truth/events.json";
const addEvent = (raw: RawCaseFiles, e: object) => fileData(raw, EVENTS).events.push({ tags: ["background"], ...e });

/** Asks for the bakery's books. `who` agrees: the owner, or the employee, who mentions nobody. */
function books(rt: Runtime, from: number, to: number, type?: string, who = OWNER): GameState {
  return run(rt, [
    V(id("loc.bakery")),
    ...getConsent(who, BOOKS),
    { type: "act", action: "campaign:act.request_business_records", target: BOOKS, window: { from, to }, citations: [], ...(type ? { query: { type } } : {}), ...by(who) } as never,
    INBOX,
  ]);
}
function alarm(rt: Runtime, from: number, to: number): GameState {
  return run(rt, [
    V(id("loc.bakery")),
    { type: "act", action: "campaign:act.request_access_log", target: ALARM, window: { from, to }, citations: [], authorization: "consent", consentFrom: id("org.bakery") } as never,
    INBOX,
    INBOX,
  ]);
}

describe("business records", () => {
  const rt = toyRuntime();

  it("write people as names, in the row only: nobody becomes known from them", () => {
    const s = books(rt, -1300, -1100, "order", EMPLOYEE);
    const [order] = held(s, "business_records");
    expect(order).toMatchObject({ subtype: "order", eventTime: -1200, characters: [], data: { customer: "Toy Neighbor", item: "two dozen rolls", deliverTo: "Main Street" } });
    expect(s.player.knownEntities).not.toContain(NEIGHBOR);
    expect(s.world.evidenceProvenance[order!.id]!.identifies).toContain(NEIGHBOR);
  });

  it("hold what a source keeps, at the places it covers or done by its owner, narrowed by kind", () => {
    const all = held(books(rt, -2900, -1), "business_records");
    expect(new Set(all.map((v) => v.subtype))).toEqual(new Set(["order", "shift"]));
    expect(held(books(rt, -2900, -1, "shift"), "business_records").every((v) => v.subtype === "shift")).toBe(true);
    // The bakery keeps no tickets: the kind can be asked for, and there are none.
    const none = books(rt, -2900, -1, "maintenance_ticket");
    expect(none.player.inbox.at(-1)!.notes).toEqual([{ code: "no_records" }]);
  });

  it("check each event's payload, and sources that keep nothing", () => {
    const errorsOf = (f: (raw: RawCaseFiles) => void) => {
      const raw = toyRaw();
      f(raw);
      return loadErrors(raw).map((e) => `${e.path}: ${e.message}`).join("\n");
    };
    expect(errorsOf((raw) => addEvent(raw, { id: id("evt.bad"), t: -5, type: "shift", actors: [], location: id("loc.bakery"), payload: { employee: id("char.ghost"), role: "baker" } }))).toMatch(/Unknown .*char\.ghost/);
    expect(errorsOf((raw) => addEvent(raw, { id: id("evt.bad"), t: -5, type: "order", actors: [id("org.bakery")], payload: { item: "rolls" } }))).toMatch(/payload\.customer/);
    expect(errorsOf((raw) => delete fileData(raw, "world/entities.json").entities.find((e: { id: string }) => e.id === BOOKS).attrs.keeps)).toMatch(/needs attrs\.keeps/);
  });
});

describe("access logs", () => {
  it("say whose code was used, when and for what", () => {
    const s = alarm(toyRuntime(), -420, -410);
    expect(held(s, "access_logs").map((v) => [v.eventTime, v.data])).toEqual([[-417, { system: "alarm", action: "disarm", user: "Toy Employee" }]]);
  });

  it("show a gap for an outage, and nothing from inside it", () => {
    const raw = toyRaw();
    addEvent(raw, { id: id("evt.alarm_down"), t: -430, tEnd: -400, type: "source_outage", actors: [ALARM] });
    expect(held(alarm(toyRuntime(raw), -440, -390), "access_logs").map((v) => v.subtype)).toEqual(["gap"]);
  });
});

describe("finding a person by name", () => {
  const find = (name: string): Command => ({ type: "act", action: "campaign:act.find_person", query: { name }, citations: [] }) as never;
  const rt = toyRuntime();

  it("returns their license and makes them known", () => {
    const s = run(rt, [find("neighbor, toy")]);
    expect(held(s, "driver_licenses").map((v) => v.characters)).toEqual([[NEIGHBOR]]);
    expect(s.player.knownEntities).toContain(NEIGHBOR);
  });

  it("says when there are too many, or none, or too little to go on", () => {
    const ask = (name: string) => {
      const r = step(rt, run(rt, []), find(name));
      if (!r.ok) throw new Error(r.errors.join());
      return r.result!;
    };
    expect(ask("jo*")).toMatchObject({ evidence: [], notes: [{ code: "too_many_matches", limit: 10 }] });
    expect(ask("Zzyzx")).toMatchObject({ evidence: [], notes: [{ code: "no_records" }] });
    expect(step(rt, run(rt, []), find("*")).ok).toBe(false);
  });

  it("matches names in records to people the player knows, and says it is only the same name", () => {
    const before = books(rt, -1300, -1100, "order", EMPLOYEE);
    const order = held(before, "business_records")[0]!;
    const matches = (s: GameState) => involvement(order, NEIGHBOR, knownContext(rt.baked, s.player));
    expect(matches(before)).toEqual([]);
    expect(matches(run(rt, [find("Toy Neighbor")], {}, before))).toMatchObject([{ via: "name", column: "customer" }]);
  });
});

/** Story rows must look like any other: the same columns filled, in the same way. */
describe("authored and generated rows of a kind fill the same columns", () => {
  const filled = (b: BakedCase, e: BakedCase["events"][number]) => {
    const p: Record<string, unknown> = { ...e.payload };
    // A doer stands in for `pharmacist`/`user` when the payload doesn't name them.
    if (e.type === "dispense") p["pharmacist"] ??= e.actors[0];
    if (e.type === "access") p["user"] ??= e.actors.find((a) => b.entities.get(a)?.kind === "character");
    return Object.keys(p).filter((k) => p[k] !== undefined).sort().join();
  };
  for (const dir of ["cases/case-000", "cases/case-001"]) {
    it(dir, () => {
      const b = loadAndBake(dir);
      for (const type of ["dispense", "shift", "access"]) {
        const of = (generated: boolean) => new Set(b.events.filter((e) => e.type === type && b.generatedBy.has(e.id) === generated).map((e) => filled(b, e)));
        const background = of(false).size ? of(true) : new Set<string>();
        for (const shape of of(false)) expect(background, `${type} in ${dir}`).toContain(shape);
      }
    });
  }
});

describe("the workplace generators", () => {
  const b = bakeRaw();
  const access = b.events.filter((e) => e.type === "access" && b.generatedBy.has(e.id));

  it("open and close each working day, and place characters only before T0", () => {
    const days = new Set(access.filter((e) => e.payload["action"] === "disarm").map((e) => Math.floor(e.t / 1440)));
    expect(days.size).toBeGreaterThan(10);
    for (const e of access) expect(e.actors.length).toBe(e.t < 0 ? 1 : 0);
  });

  it("someone absent stays on the schedule but stops showing up", () => {
    const after = -420; // D0 00:00
    const shifts = b.events.filter((e) => e.type === "shift" && e.payload["employee"] === EMPLOYEE && e.t >= after);
    expect(shifts.length).toBeGreaterThan(0);
    expect(access.filter((e) => e.payload["user"] === EMPLOYEE && e.t >= after)).toEqual([]);
  });

  it("the log wins: nobody is at work while it has them elsewhere", () => {
    const raw = toyRaw();
    // Away at the river lot on the second to last working day.
    addEvent(raw, { id: id("evt.owner_away"), t: -4320, tEnd: -2000, type: "sighting", actors: [OWNER], location: id("loc.river_lot") });
    const away = bakeRaw(raw).events.filter((e) => isGeneratedId(e.id) && e.type === "access" && e.payload["user"] === OWNER && e.t >= -4320 && e.t <= -2000);
    expect(away).toEqual([]);
  });

  it("the dispensing log credits only pharmacists on the schedule", () => {
    const c1 = loadAndBake("cases/case-001");
    const shifts = c1.events.filter((e) => e.type === "shift" && e.payload["role"] === "pharmacist");
    const fills = c1.events.filter((e) => e.type === "dispense");
    expect(fills.length).toBeGreaterThan(4000);
    for (const e of fills) {
      const who = e.payload["pharmacist"] ?? e.actors[0];
      expect(shifts.some((s) => s.payload["employee"] === who && s.t <= e.t && e.t < s.tEnd!), e.id).toBe(true);
    }
  }, 30_000);
});

describe("volume", () => {
  it("commands stay quick with 15,000 records held", () => {
    const rt = makeRuntime(loadAndBake("cases/case-001"));
    const s = run(rt, readScript("case-001-pharmacy"));
    const copies = Object.entries(s.player.evidence);
    const evidence: Record<string, unknown> = { ...s.player.evidence };
    const evidenceProvenance: Record<string, unknown> = { ...s.world.evidenceProvenance };
    for (let n = 1; Object.keys(evidence).length < 15_000; n++) {
      for (const [k, e] of copies) {
        evidence[`${k}${n}00000`] = { ...e, item: { ...e.item, id: `${k}${n}00000` } };
        evidenceProvenance[`${k}${n}00000`] = s.world.evidenceProvenance[k as never];
      }
    }
    const big = { ...s, player: { ...s.player, evidence }, world: { ...s.world, evidenceProvenance } } as GameState;
    const started = performance.now();
    for (let i = 0; i < 4; i++) run(rt, [{ type: "wait", minutes: 10 }], {}, big);
    expect((performance.now() - started) / 4).toBeLessThan(1000);
  }, 30_000);
});

it("every kind of record a business can keep has a spec and an event type", () => {
  expect(RECORD_KINDS.length).toBe(7);
  expect(checkCase("cases/case-000").ok).toBe(true);
});
