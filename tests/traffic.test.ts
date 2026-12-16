import { describe, expect, it } from "vitest";
import type { BakedCase } from "../engine/bake/bake";
import type { Character } from "../engine/model/character";
import { clockAt, isWeekend, parseT0Calendar, weekdayOf } from "../engine/model/calendar";
import { checkPhysical } from "../compiler/validate/physical";
import { bakeRaw, fileData, loadWorldRules, toyRaw } from "./helpers";

const MAIN = "case-000:gen.main_street_traffic";
const BAKERY = "case-000:gen.bakery_street_traffic";
const SEEDS = Array.from({ length: 10 }, (_, i) => `traffic-${i}`);

const passesOf = (b: BakedCase, gen: string) => b.events.filter((e) => b.generatedBy.get(e.id) === gen);

/** Expected passes over a generator's window, from the profile (what the sampler aims for). */
function expectedPasses(b: BakedCase, gen: string, volume = 1): number {
  const g = b.generators.find((x) => x.id === gen)!;
  if (g.type !== "vehicle_traffic") throw new Error(`${gen} makes no traffic`);
  const profile = loadWorldRules().background.trafficProfiles[g.profile]!;
  const anchor = parseT0Calendar(b.manifest.t0Calendar!);
  let sum = 0;
  for (let t = g.window.from; t < g.window.to; t++) {
    const c = clockAt(t, anchor);
    const rates = isWeekend(c.weekday) ? (profile.weekend ?? profile.weekday) : profile.weekday;
    sum += (rates[c.hour]! * g.scale * volume) / 60;
  }
  return sum;
}

describe("calendar", () => {
  it("weekdayOf agrees with Date for a range of dates", () => {
    for (let day = 0; day < 800; day += 7) {
      const d = new Date(Date.UTC(2025, 0, 1 + day));
      expect(weekdayOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())).toBe(d.getUTCDay());
    }
  });

  it("reads the clock at negative and positive game times", () => {
    const anchor = parseT0Calendar("2026-03-10T07:00"); // a Tuesday
    expect(anchor).toEqual({ t0MinuteOfDay: 420, t0Weekday: 2 });
    expect(clockAt(0, anchor)).toEqual({ day: 0, minuteOfDay: 420, hour: 7, weekday: 2 });
    expect(clockAt(-415, anchor)).toEqual({ day: 0, minuteOfDay: 5, hour: 0, weekday: 2 });
    expect(clockAt(-480, anchor)).toEqual({ day: -1, minuteOfDay: 1380, hour: 23, weekday: 1 });
    expect(clockAt(1020, anchor)).toEqual({ day: 1, minuteOfDay: 0, hour: 0, weekday: 3 });
  });
});

describe("vehicle_traffic", () => {
  const baked = SEEDS.map((seed) => bakeRaw(toyRaw(), { seed }));

  it("produces volume close to the profile", () => {
    for (const gen of [MAIN, BAKERY]) {
      const mean = baked.reduce((n, b) => n + passesOf(b, gen).length, 0) / baked.length;
      const expected = expectedPasses(baked[0]!, gen);
      expect(Math.abs(mean - expected) / expected).toBeLessThan(0.05);
    }
  });

  it("hits the calibration target: about 100 passes per 6 hours on a main road", () => {
    const b = baked[0]!;
    const g = b.generators.find((x) => x.id === MAIN)!;
    const per6h = (passesOf(b, MAIN).length * 360) / (g.window.to - g.window.from);
    expect(per6h).toBeGreaterThan(85);
    expect(per6h).toBeLessThan(115);
  });

  it("scales with the case's background volume", () => {
    const raw = toyRaw();
    fileData(raw, "manifest.json").noise.backgroundVolume = { cctv: 0.5 };
    const half = SEEDS.slice(0, 5).map((seed) => passesOf(bakeRaw(raw, { seed }), MAIN).length);
    const mean = half.reduce((a, b) => a + b, 0) / half.length;
    const expected = expectedPasses(baked[0]!, MAIN, 0.5);
    expect(Math.abs(mean - expected) / expected).toBeLessThan(0.07);
  });

  it("follows the time of day: nights are quieter than rush hour", () => {
    const anchor = parseT0Calendar(baked[0]!.manifest.t0Calendar!);
    const byHour = new Array<number>(24).fill(0);
    for (const b of baked) for (const e of passesOf(b, MAIN)) byHour[clockAt(e.t, anchor).hour]!++;
    expect(byHour[17]!).toBeGreaterThan(byHour[3]! * 10);
  });

  it("writes vehicle_pass events with a vehicle actor and a direction", () => {
    const e = passesOf(baked[0]!, MAIN)[0]!;
    expect(e.type).toBe("vehicle_pass");
    expect(e.tags).toEqual(["background"]);
    expect(e.location).toBe("case-000:loc.main_street");
    expect(e.actors).toEqual([e.payload["vehicle"]]);
    expect(["east", "west"]).toContain(e.payload["direction"]);
    expect(e.id).toMatch(/^case-000:evt\.gen\.main_street_traffic\.\d{6}$/);
  });

  it("recurs: some vehicles pass often, and some pass both cameras", () => {
    for (const b of baked) {
      const seen = new Map<string, Set<string>>();
      const count = new Map<string, number>();
      for (const e of b.events) {
        if (e.type !== "vehicle_pass" || !b.generatedBy.has(e.id)) continue;
        const v = e.actors[0]!;
        count.set(v, (count.get(v) ?? 0) + 1);
        seen.set(v, (seen.get(v) ?? new Set()).add(e.location!));
      }
      expect(Math.max(...count.values())).toBeGreaterThanOrEqual(5);
      expect([...seen.values()].filter((s) => s.size === 2).length).toBeGreaterThan(5);
      expect(b.generatedEntities.filter((e) => e.kind === "vehicle").length).toBe(count.size);
    }
  });

  it("creates vehicles with catalog attributes and unique plates that never match an authored one", () => {
    const rules = loadWorldRules().background.vehicles!;
    for (const b of baked) {
      const plates = b.generatedEntities.filter((e) => e.kind === "vehicle").map((v) => v.attrs["plate"] as string);
      expect(new Set(plates).size).toBe(plates.length);
      expect(plates).not.toContain("TOY-001");
      for (const v of b.generatedEntities.filter((e) => e.kind === "vehicle")) {
        expect(v.attrs["plate"]).toMatch(/^[A-Z]{3}-\d{4}$/);
        expect(rules.bodyTypes.map((x) => x.value)).toContain(v.attrs["bodyType"]);
        expect(rules.colors.map((x) => x.value)).toContain(v.attrs["color"]);
      }
    }
  });

  it("registers each generated vehicle to a named background owner", () => {
    const first = new Set(loadWorldRules().background.names!.first.map((n) => n.value));
    for (const b of baked.slice(0, 3)) {
      const vehicles = b.generatedEntities.filter((e) => e.kind === "vehicle");
      const owners = b.generatedEntities.filter((e) => e.kind === "character" && !/\.(owner|neighbor)\./.test(e.id)) as Character[];
      expect(owners).toHaveLength(vehicles.length);
      for (const v of vehicles) {
        const reg = v.links.filter((l) => l.rel === "registered_to");
        expect(reg).toHaveLength(1);
        const owner = b.entities.get(reg[0]!.to) as Character;
        expect(owner).toMatchObject({ kind: "character", caseRole: "bystander" });
        expect(first.has(owner.name.split(" ")[0]!)).toBe(true);
        expect(owner.id).toMatch(/^case-000:char\.gen\.\d{4}$/);
      }
    }
  });

  it("names owners from their own stream: the same seed gives the same owners, and owners never move pass times", () => {
    const again = bakeRaw(toyRaw(), { seed: SEEDS[0]! });
    expect(again.generatedEntities).toEqual(baked[0]!.generatedEntities);
    const rules = loadWorldRules();
    delete (rules.background as { names?: unknown }).names;
    // The bus has named passengers, the police named callers and each door a neighbor, so they need names.
    const raw = toyRaw();
    raw.files = raw.files.filter((f) => f.path !== "generators/public.json");
    for (const e of fileData(raw, "world/entities.json").entities) delete e.attrs?.doors;
    fileData(raw, "generators/money.json").generators.splice(1, 1);
    const noOwners = bakeRaw(raw, { seed: SEEDS[0]!, rules });
    expect(noOwners.generatedEntities.every((e) => e.kind !== "character")).toBe(true);
    expect(passesOf(noOwners, MAIN).map((e) => [e.t, e.actors[0]])).toEqual(passesOf(baked[0]!, MAIN).map((e) => [e.t, e.actors[0]]));
  });

  it("is physically consistent by construction", () => {
    for (const b of baked) expect(checkPhysical(b)).toEqual([]);
  });
});
