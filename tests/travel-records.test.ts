import { describe, expect, it } from "vitest";
import { validateRun } from "../compiler/validate/run";
import { validateBaked } from "../compiler/validate";
import type { BakedCase } from "../engine/bake/bake";
import { PhoneLife, StoryLog } from "../engine/generators/phone-life";
import type { Character } from "../engine/model/character";
import type { Command } from "../engine/runtime/commands";
import type { GameState } from "../engine/runtime/game";
import { Session } from "../engine/session";
import { bakeRaw, fileData, loadErrors, run, toyRaw, toyRuntime } from "./helpers";

/** Bus tickets, departures and the people who ordinarily travel, on the toy case. */

const id = (s: string) => `case-000:${s}`;
const [OWNER, NEIGHBOR, STATION, CAPITAL, OFFICE] = [id("char.owner"), id("char.neighbor"), id("loc.bus_station"), id("loc.capital"), id("src.bus_tickets")];
const DAY = 1440;
const INBOX: Command = { type: "wait", until: "inbox" };
const act = (action: string, extra: object): Command => ({ type: "act", action: `campaign:act.${action}`, citations: [], ...extra }) as never;
const held = (s: GameState, subtype: string) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.category === "travel" && v.subtype === subtype);
const check = (who: string) => act("check_tickets", { target: who });
const pull = (from: number, to: number) => act("pull_ticket_sales", { target: OFFICE, window: { from, to } });

const rt = toyRuntime();
const b = rt.baked;
const made = (c: BakedCase, type: string) => c.events.filter((e) => e.type === type && c.generatedBy.get(e.id) === id("gen.buses"));

describe("the timetable and its passengers", () => {
  const seeds = ["case-000", "s1", "s2", "s3"].map((seed) => bakeRaw(toyRaw(), { seed }));

  it("every service leaves on its days, with or without anyone on it", () => {
    for (const c of seeds) {
      const times = new Set(c.events.filter((e) => e.type === "bus_departure").map((e) => e.t));
      // T0 is a Tuesday at 07:00.
      for (let day = -20; day <= 1; day++) {
        const weekday = (((2 + day) % 7) + 7) % 7;
        expect(times.has(day * DAY + 160), `day ${day}, 09:40`).toBe(true);
        expect(times.has(day * DAY - 30), `day ${day}, 06:30`).toBe(weekday >= 1 && weekday <= 5);
      }
      expect(made(c, "bus_departure").some((e) => e.actors.length === 0)).toBe(true);
    }
  });

  it("whoever gets on has a ticket, gets off at the other end, and has their phone with them", () => {
    for (const c of seeds) {
      const life = PhoneLife.of(c);
      const story = new StoryLog(c, c.events);
      let riders = 0;
      for (const bus of made(c, "bus_departure")) {
        for (const who of bus.actors.filter((a) => a.includes(":char."))) {
          riders++;
          expect(made(c, "ticket_purchase").some((e) => e.payload["passenger"] === who && e.payload["departs"] === bus.t && e.t <= bus.t), bus.id).toBe(true);
          const there = made(c, "bus_arrival").find((e) => e.actors.includes(who) && e.t === bus.t + 90);
          if (!there) continue;
          const phone = life.phoneOf(who)!;
          expect(there.actors).toContain(phone);
          // Out of town, no tower of the case has it.
          expect(life.stays(phone, there.t, there.tEnd!, story), there.id).toEqual([]);
        }
      }
      expect(riders).toBeGreaterThan(10);
    }
  });

  it("contradicts nothing in the log, and adds no second departure to one the case wrote", () => {
    for (const c of seeds) expect(validateBaked(c).filter((f) => f.severity === "error")).toEqual([]);
    const empty = toyRaw();
    fileData(empty, "generators/money.json").generators[1].services.forEach((s: { passengers: number }) => (s.passengers = 0));
    const c = bakeRaw(empty);
    const authored = c.events.find((e) => e.id === id("evt.neighbor_takes_bus"))!;
    expect(c.events.filter((e) => e.type === "bus_departure" && e.t === authored.t)).toEqual([authored]);
  });
});

describe("requests", () => {
  const known = run(rt, [act("find_person", { query: { name: "Toy Neighbor" } }), check(OWNER)]);

  it("nobody sold the owner a ticket: an answer on their page, and no record", () => {
    expect(held(known, "ticket")).toEqual([]);
    expect(known.player.knownEntities).toContain(OFFICE);
    const field = new Session(rt, known).personPage(OWNER)!.sections.flatMap((x) => x.fields).find((f) => f.id === "tickets")!;
    expect(field).toMatchObject({ values: [], nothingOnFileAt: expect.any(Number) });
  });

  it("a ticket in someone's name shows on their page", () => {
    const s = run(rt, [check(NEIGHBOR)], {}, known);
    expect(held(s, "ticket").map((v) => v.data)).toEqual([{ passenger: "Toy Neighbor", route: "Capital", departs: -4 * DAY + 160, price: 18.5, payment: "cash", card: null }]);
    const field = new Session(rt, s).personPage(NEIGHBOR)!.sections.flatMap((x) => x.fields).find((f) => f.id === "tickets")!;
    expect(field.values).toHaveLength(1);
    expect(validateRun(b, s)).toEqual([]);
  });

  it("all sales of a stretch of time: names and departures, and nobody made known", () => {
    const s = run(rt, [pull(-5 * DAY, -1), INBOX], {}, known);
    const [tickets, buses] = [held(s, "ticket"), held(s, "departure")];
    expect(tickets.length).toBeGreaterThan(3);
    expect(tickets.map((v) => v.data["passenger"])).toContain("Toy Neighbor");
    expect(new Set(buses.map((v) => v.eventTime)).size).toBe(buses.length);
    expect(buses.map((v) => v.eventTime)).toContain(-4 * DAY + 160);
    for (const v of [...tickets, ...buses]) expect([v.characters, v.locations]).toEqual([[], [STATION]]);
    expect(s.player.knownEntities.filter((x) => x.includes(".gen."))).toEqual(known.player.knownEntities.filter((x) => x.includes(".gen.")));
    expect(s.player.knownEntities).not.toContain(CAPITAL);
    expect(validateRun(b, s)).toEqual([]);
  });

  it("a card ticket carries the last digits of its buyer's account", () => {
    const s = run(rt, [pull(-20 * DAY, -1), INBOX], {}, known);
    const paid = held(s, "ticket").filter((v) => v.data["payment"] === "card");
    expect(paid.length).toBeGreaterThan(5);
    for (const v of paid) {
      const buyer = [...b.entities.values()].filter((e) => e.kind === "character" && (e as Character).name === v.data["passenger"]).map((e) => e.id as string);
      const endings = [...b.entities.values()].filter((e) => e.kind === "account" && buyer.includes(e.links[0]!.to)).map((e) => e.attrs["ending"]);
      expect(endings, v.id).toContain(v.data["card"]);
    }
    expect(held(s, "ticket").filter((v) => v.data["payment"] === "cash").every((v) => v.data["card"] === null)).toBe(true);
  });
});

it("a case that lists travel needs someone who sells tickets", () => {
  const raw = toyRaw();
  const town = fileData(raw, "world/town.json");
  town.entities = town.entities.filter((e: { id: string }) => e.id !== OFFICE);
  expect(loadErrors(raw).map((e) => e.message)).toEqual([expect.stringMatching(/needs someone who sells tickets/)]);
});
