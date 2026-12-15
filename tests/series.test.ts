import { describe, expect, it } from "vitest";
import { validateBaked } from "../compiler/validate";
import { bakeCase } from "../engine/bake/bake";
import { buildCase, type RawCaseFiles } from "../engine/load/case-package";
import type { LoadError } from "../engine/load/errors";
import { makeRuntime } from "../engine/runtime/game";
import { bakeRaw, fileData, loadRaw, loadStandardActions, loadWorldRules, run, toyRaw, WAIT } from "./helpers";

// case-000: T0 is Tuesday 2026-03-10 07:00.
const NS = "case-000";
const O = `${NS}:char.owner`;
const N = `${NS}:char.neighbor`;
const E = `${NS}:char.employee`;
const BAKERY = `${NS}:loc.bakery`;
const MAIN = `${NS}:loc.main_street`;

const rules = loadWorldRules();
const standard = loadStandardActions();

/** A daily delivery series: the owner and one of two helpers, at the bakery, from D-3 to D0. */
function delivery(extra: Record<string, unknown> = {}) {
  return {
    id: `${NS}:series.delivery`,
    recurrence: { from: "D-3 05:00", to: "D0 05:00", every: "1d" },
    slots: { helper: { values: [{ who: N }, { who: E }] } },
    events: [
      { id: `${NS}:evt.delivery`, type: "delivery", actors: [O, "$helper.who"], location: BAKERY, tags: ["background"] },
      { id: `${NS}:evt.delivery_note`, offset: "30m", duration: "10m", type: "document_prepared", actors: [O], location: BAKERY, payload: { by: "$helper.who" }, tags: ["background"] },
    ],
    ...extra,
  };
}

function withSeries(...series: unknown[]): RawCaseFiles {
  const raw = toyRaw();
  raw.files = [...raw.files, { path: "truth/series.json", data: { series } }];
  return raw;
}

function errorsOf(raw: RawCaseFiles): LoadError[] {
  const r = buildCase(raw, rules, undefined, standard);
  expect(r.ok, "expected the case to fail").toBe(false);
  return r.ok ? [] : r.errors;
}

const fmt = (e: LoadError[]) => e.map((x) => `${x.file}: ${x.path}: ${x.message}`).join("\n");

describe("event series expansion", () => {
  const b = bakeRaw(withSeries(delivery()));
  const ofTemplate = (tpl: string) => b.events.filter((e) => b.seriesTemplateOf.get(e.id) === tpl);

  it("makes one group of events per occurrence, with numbered ids in time order", () => {
    const d = ofTemplate(`${NS}:evt.delivery`);
    expect(d.map((e) => e.id)).toEqual([1, 2, 3].map((k) => `${NS}:evt.delivery.s${k}`));
    // D-3 05:00 with T0 at D0 07:00: −3 days − 2 h.
    expect(d.map((e) => e.t)).toEqual([-3 * 1440 - 120, -2 * 1440 - 120, -1440 - 120]);
    expect(b.bake.seriesEvents).toBe(6);
  });

  it("applies offsets and durations, and fills slots in turn", () => {
    const notes = ofTemplate(`${NS}:evt.delivery_note`);
    expect(notes[0]).toMatchObject({ t: -3 * 1440 - 90, tEnd: -3 * 1440 - 80, payload: { by: N } });
    expect(ofTemplate(`${NS}:evt.delivery`).map((e) => e.actors[1])).toEqual([N, E, N]);
  });

  it("instances point at the series in error messages and count as authored truth", () => {
    expect(b.origins.get(`${NS}:evt.delivery.s2`)).toEqual({ file: "truth/series.json", path: "series[0].events[0]" });
    expect(b.generatedBy.has(`${NS}:evt.delivery.s2`)).toBe(false);
  });

  it("leaves the background generators' output alone", () => {
    const plain = bakeRaw();
    const gen = (x: typeof b) => x.events.filter((e) => x.generatedBy.has(e.id));
    expect(gen(b)).toEqual(gen(plain));
  });

  it("weekly recurrences follow the calendar", () => {
    const raw = withSeries(
      delivery({ recurrence: { from: "D-14 00:00", to: "D0 00:00", weekly: [{ weekday: 2, time: "15:10" }, { weekday: 5, time: "09:00" }] } }),
    );
    const t = bakeRaw(raw).events.filter((e) => e.id.startsWith(`${NS}:evt.delivery.s`)).map((e) => e.t);
    // T0 is a Tuesday: Tuesdays at D-14 and D-7, Fridays at D-11 and D-4.
    const at = (day: number, minute: number) => day * 1440 + minute - 420;
    expect(t).toEqual([at(-14, 910), at(-11, 540), at(-7, 910), at(-4, 540)]);
  });

  it("skips exceptions", () => {
    const raw = withSeries(delivery({ recurrence: { from: "D-3 05:00", to: "D0 05:00", every: "1d", except: [{ from: "D-2 00:00", to: "D-1 00:00" }] } }));
    expect(bakeRaw(raw).events.filter((e) => e.id.startsWith(`${NS}:evt.delivery.s`)).map((e) => e.id)).toEqual([`${NS}:evt.delivery.s1`, `${NS}:evt.delivery.s2`]);
  });

  it("jitter is seeded, bounded and independent per series", () => {
    const jittered = delivery({ recurrence: { from: "D-30 05:00", to: "D0 05:00", every: "1d", jitter: "20m" } });
    const times = (seed: string, ...more: unknown[]) =>
      bakeRaw(withSeries(jittered, ...more), { seed })
        .events.filter((e) => /evt\.delivery\.s\d+$/.test(e.id))
        .map((e) => e.t);
    const a = times("x");
    expect(times("x")).toEqual(a);
    expect(times("y")).not.toEqual(a);
    a.forEach((t, i) => expect(Math.abs(t - (-30 * 1440 - 120 + i * 1440))).toBeLessThanOrEqual(20));
    const other = { ...delivery(), id: `${NS}:series.other`, events: [{ id: `${NS}:evt.other`, type: "sighting", actors: [N], location: MAIN, tags: ["background"] }] };
    expect(times("x", other)).toEqual(a);
  });

  it("random slots are seeded", () => {
    const s = delivery({ slots: { helper: { order: "random", values: [{ who: N }, { who: E }] } }, recurrence: { from: "D-30 05:00", to: "D0 05:00", every: "1d" } });
    const who = (seed: string) => bakeRaw(withSeries(s), { seed }).events.filter((e) => /evt\.delivery\.s\d+$/.test(e.id)).map((e) => e.actors[1]);
    expect(who("x")).toEqual(who("x"));
    expect(new Set(who("x"))).toEqual(new Set([N, E]));
  });
});

describe("event series checks", () => {
  it("slot references must name a slot and a field every value has", () => {
    const s = delivery();
    s.events[0]!.actors = [O, "$helpr.who"];
    (s.slots.helper.values as Record<string, string>[])[1] = { name: E };
    const e = fmt(errorsOf(withSeries(s)));
    expect(e).toMatch(/truth\/series\.json: series\[0\]\.events\[0\]\.actors\[1\]: No slot "helpr" in this series \(slots: helper\)/);
    expect(e).toMatch(/series\[0\]\.slots\.helper\.values\[1\]: "\$helper\.who" is used, but this value has no "who"/);
  });

  it("every slot value is checked like an authored event, once per problem", () => {
    const s = delivery();
    s.slots.helper.values.push({ who: `${NS}:char.ghost` }, { who: `${NS}:char.ghost` });
    const errs = errorsOf(withSeries(s)).filter((x) => /char\.ghost/.test(x.message));
    // Reported once although two values hold it. (The paperwork's payload is free-form: not a reference.)
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatchObject({ file: "truth/series.json", path: "series[0].events[0].actors[1]" });
  });

  it("weekly series need t0Calendar", () => {
    const raw = withSeries(delivery({ recurrence: { from: -1000, to: 0, weekly: [{ weekday: 1, time: "09:00" }] } }));
    delete fileData(raw, "manifest.json").t0Calendar;
    delete fileData(raw, "generators/traffic.json").generators;
    fileData(raw, "generators/traffic.json").generators = [];
    expect(fmt(errorsOf(raw))).toMatch(/series\[0\]\.recurrence\.weekly: Weekly series need the manifest's t0Calendar/);
  });

  it("a recurrence gives exactly one of weekly or every", () => {
    const raw = withSeries(delivery({ recurrence: { from: -1000, to: 0 } }));
    expect(fmt(errorsOf(raw))).toMatch(/series\[0\]\.recurrence: Give exactly one of weekly or every/);
  });

  it("authored ids can't look like occurrences", () => {
    const raw = withSeries(delivery());
    fileData(raw, "truth/events.json").events.push({ id: `${NS}:evt.delivery.s2`, t: -5000, type: "x", actors: [O], location: BAKERY, tags: ["background"] });
    expect(fmt(errorsOf(raw))).toMatch(/"case-000:evt\.delivery\.s2" collides with the ids this series generates/);
  });

  it("validators check occurrences and point at the series", () => {
    const s = delivery();
    s.events[0]!.location = MAIN; // the owner is at main street at the same minute as the paperwork? No: 30 min apart, 4 min drive: fine
    s.events[1]!.offset = "1m"; // 1 minute later at the bakery: main street → bakery takes 4
    const f = validateBaked(bakeRaw(withSeries(s))).filter((x) => x.check === "physical");
    expect(f.length).toBeGreaterThan(0);
    expect(f[0]).toMatchObject({ file: "truth/series.json", path: "series[0].events[1]" });
  });
});

describe("event series at runtime", () => {
  it("eventOccurred on a template matches its occurrences", () => {
    const raw = withSeries(
      delivery({ recurrence: { from: "D0 09:00", to: "D1 09:00", every: "12h" } }),
    );
    fileData(raw, "behaviors/rules.json").rules.push({
      id: `${NS}:rule.notices_deliveries`,
      trigger: { eventOccurred: { id: `${NS}:evt.delivery`, withinLast: 0 } },
      once: false,
      effects: [{ type: "adjustCounter", counter: `${NS}:ctr.alert`, delta: 1 }],
    });
    const r = bakeCase(loadRaw(raw));
    if (!r.ok) throw new Error(fmt(r.errors));
    const s = run(makeRuntime(r.baked), [WAIT(24 * 60)]);
    expect(s.world.firedRules.filter((x) => x.id === `${NS}:rule.notices_deliveries`).map((x) => x.at)).toEqual([120, 840]);
  });
});
