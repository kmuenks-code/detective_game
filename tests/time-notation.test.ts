import { describe, expect, it } from "vitest";
import { buildCase, type RawCaseFiles } from "../engine/load/case-package";
import { anchorFrom, parseDuration, parseGameTime, resolveTimeNotation } from "../engine/load/time-notation";
import { caseTimeFormatter } from "../engine/model/calendar";
import { fileData, loadRaw, loadStandardActions, loadWorldRules, toyRaw } from "./helpers";

// case-000: T0 is 2026-03-10T07:00.
const anchor = { t0MinuteOfDay: 7 * 60, t0DayNumber: 0 };

describe("parseGameTime", () => {
  it("reads day + clock relative to T0's day", () => {
    expect(parseGameTime("D0 07:00", anchor)).toBe(0);
    expect(parseGameTime("D0 00:05", anchor)).toBe(-415);
    expect(parseGameTime("D-1 23:30", anchor)).toBe(-450);
    expect(parseGameTime("D2 07:00", anchor)).toBe(2880);
  });

  it("honours t0DayNumber (a bible that calls the report day Day 1)", () => {
    const a = { t0MinuteOfDay: 8 * 60, t0DayNumber: 1 };
    expect(parseGameTime("D1 08:00", a)).toBe(0);
    expect(parseGameTime("D-1 23:30", a)).toBe(-(24 * 60 + 8 * 60 + 30));
    expect(parseGameTime("D0 00:20", a)).toBe(-(8 * 60 + 24 * 60 - 20));
    expect(parseGameTime("D4 08:00", a)).toBe(72 * 60);
  });

  it("reads offsets in the debug-output form", () => {
    expect(parseGameTime("T+0d 00:00", undefined)).toBe(0);
    expect(parseGameTime("T+2d 09:30", undefined)).toBe(2 * 1440 + 570);
    expect(parseGameTime("T-0d 06:55", undefined)).toBe(-415);
  });

  it("rejects malformed times, and day notation without an anchor", () => {
    expect(parseGameTime("D-1 2330", anchor)).toEqual({ error: expect.stringMatching(/Not a time/) });
    expect(parseGameTime("D0 24:00", anchor)).toEqual({ error: expect.stringMatching(/clock time/) });
    expect(parseGameTime("D0 07:00", undefined)).toEqual({ error: expect.stringMatching(/t0Calendar/) });
  });
});

describe("parseDuration", () => {
  it("reads days, hours and minutes", () => {
    expect(parseDuration("30m")).toBe(30);
    expect(parseDuration("2h")).toBe(120);
    expect(parseDuration("1h30m")).toBe(90);
    expect(parseDuration("1d 6h")).toBe(1800);
    expect(parseDuration("-2h")).toBe(-120);
  });
  it("rejects anything else", () => {
    for (const s of ["", "2 hours", "h", "1.5h", "30"]) expect(parseDuration(s)).toEqual({ error: expect.stringMatching(/Not a duration/) });
  });
});

describe("resolveTimeNotation", () => {
  it("converts only time and duration keys, never free-form objects or location ids", () => {
    const { data, errors } = resolveTimeNotation(
      {
        t: "D0 06:00",
        tEnd: "T+0d 00:00",
        delay: "1h",
        payload: { t: "D0 06:00", from: "case-000:loc.bakery" },
        effects: [{ type: "relocateEntity", entity: "case-000:veh.van", to: "case-000:loc.river_lot" }],
        window: { from: "D-1 00:00", to: "D1 00:00" },
        trigger: { all: [{ timeAfter: "D1 07:00" }, { eventOccurred: { id: "x", before: "T+1d 00:00" } }] },
        statement: "D0 06:00",
      },
      anchor,
      "f.json",
    );
    expect(errors).toEqual([]);
    expect(data).toEqual({
      t: -60,
      tEnd: 0,
      delay: 60,
      payload: { t: "D0 06:00", from: "case-000:loc.bakery" },
      effects: [{ type: "relocateEntity", entity: "case-000:veh.van", to: "case-000:loc.river_lot" }],
      window: { from: -1860, to: 1020 },
      trigger: { all: [{ timeAfter: 1440 }, { eventOccurred: { id: "x", before: 1440 } }] },
      statement: "D0 06:00",
    });
  });

  it("does not mutate its input", () => {
    const input = { t: "D0 06:00" };
    resolveTimeNotation(input, anchor, "f.json");
    expect(input.t).toBe("D0 06:00");
  });
});

describe("time notation in a case", () => {
  const rules = loadWorldRules();
  const standard = loadStandardActions();

  it("loads the same as minutes", () => {
    const raw = toyRaw();
    const events = fileData(raw, "truth/events.json").events as { id: string; t: number | string }[];
    events.find((e) => e.id === "case-000:evt.employee_takes_van")!.t = "D0 00:05";
    const m = fileData(raw, "manifest.json");
    m.timeLimit = "2d";
    const c = loadRaw(raw);
    expect(c.events.find((e) => e.id === "case-000:evt.employee_takes_van")!.t).toBe(-415);
    expect(c.manifest.timeLimit).toBe(2880);
  });

  it("reports a bad notation once, at its path", () => {
    const raw: RawCaseFiles = toyRaw();
    const events = fileData(raw, "truth/events.json").events as { t: number | string }[];
    events[0]!.t = "yesterday";
    const r = buildCase(raw, rules, undefined, standard);
    expect(r.ok).toBe(false);
    const hits = r.ok ? [] : r.errors.filter((e) => e.file === "truth/events.json" && e.path === "events[0].t");
    expect(hits).toHaveLength(1);
    expect(hits[0]!.message).toMatch(/Not a time: "yesterday"/);
  });

  it("day notation needs t0Calendar", () => {
    const raw = toyRaw();
    delete fileData(raw, "manifest.json").t0Calendar;
    fileData(raw, "truth/events.json").events[0].t = "D-6 00:00";
    const r = buildCase(raw, rules, undefined, standard);
    expect(r.ok ? [] : r.errors.map((e) => e.message).join("\n")).toMatch(/needs the manifest's t0Calendar/);
  });
});

describe("caseTimeFormatter", () => {
  it("prints bible days when the case numbers them", () => {
    const f = caseTimeFormatter({ t0Calendar: "2026-12-14T08:00", t0DayNumber: 1 });
    expect(f(0)).toBe("D1 08:00 (T+0d 00:00)");
    expect(f(-1950)).toBe("D-1 23:30 (T-1d 08:30)");
  });
  it("falls back to offsets", () => {
    expect(caseTimeFormatter({ t0Calendar: "2026-12-14T08:00" })(-415)).toBe("T-0d 06:55");
  });
  it("anchorFrom ignores a missing or broken t0Calendar", () => {
    expect(anchorFrom(undefined, 1)).toBeUndefined();
    expect(anchorFrom("tomorrow", 1)).toBeUndefined();
    expect(anchorFrom("2026-12-14T08:00", undefined)).toEqual({ t0MinuteOfDay: 480, t0DayNumber: 0 });
  });
});
