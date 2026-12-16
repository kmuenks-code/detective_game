import { describe, expect, it } from "vitest";
import { validateCase } from "../compiler/validate";
import type { BakedCase } from "../engine/bake/bake";
import { PhoneLife, StoryLog } from "../engine/generators/phone-life";
import type { RawCaseFiles } from "../engine/load/case-package";
import { knowledgeKey } from "../engine/load/case-package";
import { bakeRaw, fileData, formatErrors, I, loadErrors, run, toyRaw, toyRuntime, WAIT } from "./helpers";

/** Death (milestone 8b.5): the dead do, learn and answer nothing, and nothing tells the player. */

const id = (s: string) => `case-000:${s}`;
const NEIGHBOR = id("char.neighbor");
const EMPLOYEE = id("char.employee");
const OWNER = id("char.owner");
const P_NEIGHBOR = id("phone.neighbor");
const DAY = 1440;
const DIED = -300;

const death = (extra: object = {}) => ({
  id: id("evt.neighbor_dies"),
  t: DIED,
  type: "death",
  actors: [NEIGHBOR, P_NEIGHBOR],
  location: id("loc.river_lot"),
  payload: { deceased: NEIGHBOR, cause: "a fall" },
  tags: ["core"],
  ...extra,
});

function rawWith(...events: object[]): RawCaseFiles {
  const raw = toyRaw();
  // What the neighbor does later in the toy case, they won't here.
  raw.files = raw.files.filter((f) => f.path !== "truth/online.json");
  const rules = fileData(raw, "behaviors/rules.json");
  rules.rules = rules.rules.filter((r: { id: string }) => r.id !== id("rule.employee_deletes_post"));
  const schedule = fileData(raw, "behaviors/schedule.json");
  schedule.schedule = schedule.schedule.filter((x: { id: string }) => x.id !== id("sched.neighbor_tip"));
  fileData(raw, "truth/events.json").events.push(...events);
  return raw;
}

const problems = (raw: RawCaseFiles) => validateCase(bakeRaw(raw)).filter((f) => f.check !== "noise").map((f) => `${f.severity}: ${f.path}: ${f.message}`);
const logOf = (c: BakedCase) => new StoryLog(c, c.events);

describe("after a death in the log", () => {
  const b = bakeRaw(rawWith(death()));
  const life = PhoneLife.of(b);

  it("their phone lies where it was, and only receives", () => {
    const before = life.talk(P_NEIGHBOR, DIED - 10 * DAY, DIED, logOf(b));
    expect(before.some((e) => e.actors[0] === P_NEIGHBOR)).toBe(true);
    const after = life.talk(P_NEIGHBOR, DIED + 1, DIED + 2 * DAY, logOf(b));
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((e) => e.actors[1] === P_NEIGHBOR && e.payload["answered"] !== true)).toBe(true);
    const river = life.towerOf.get(id("loc.river_lot"));
    expect(life.stays(P_NEIGHBOR, DIED, DIED + 2 * DAY, logOf(b))).toEqual([expect.objectContaining({ area: river, from: DIED, to: DIED + 2 * DAY })]);
    // Up to then it is as it would have been.
    const alive = bakeRaw();
    const was = (c: BakedCase) => PhoneLife.of(c).stays(P_NEIGHBOR, -5 * DAY, -2 * DAY, logOf(c)).map((s) => [s.area, s.from, s.to]);
    expect(was(b)).toEqual(was(alive));
  });

  it("the log can move the phone, or switch it off", () => {
    const c = bakeRaw(
      rawWith(
        death(),
        { id: id("evt.body_moved"), t: DIED + 60, tEnd: DIED + 90, type: "trip", actors: [EMPLOYEE, NEIGHBOR, P_NEIGHBOR], location: id("loc.impound_lot"), payload: { from: id("loc.river_lot") }, tags: ["core"] },
        { id: id("evt.phone_dropped"), t: DIED + 120, type: "phone_stationary", actors: [P_NEIGHBOR], location: id("loc.bakery"), tags: ["core"] },
        { id: id("evt.phone_dies"), t: DIED + 240, type: "phone_off", actors: [P_NEIGHBOR], location: id("loc.bakery"), tags: ["core"] },
      ),
    );
    const stays = PhoneLife.of(c).stays(P_NEIGHBOR, DIED, DIED + DAY, logOf(c));
    const area = (p: string) => PhoneLife.of(c).towerOf.get(id(p));
    // Both lots are in the same area, with the drive between them.
    expect(stays.map((s) => s.area)).toEqual([area("loc.river_lot"), area("loc.impound_lot"), area("loc.bakery")]);
    expect(stays.at(-1)!.to).toBe(DIED + 240);
  });

  it("asked for, they are as hard to reach as anyone", () => {
    const rt = toyRuntime(rawWith(death()));
    const raw = rawWith();
    fileData(raw, "world/characters.json").characters.find((c: { id: string }) => c.id === NEIGHBOR).interview = { unreachable: true };
    const ask = (r: typeof rt) => {
      const s = run(r, [I(NEIGHBOR)], {}, knowing(r));
      return { log: s.player.log, interviews: s.player.interviews, known: s.player.knownEntities, clock: s.player.clock };
    };
    const dead = ask(rt);
    expect(dead.log.at(-1)).toMatchObject({ result: "unreachable" });
    expect(dead).toEqual(ask(toyRuntime(raw)));
  });

  it("a body can be moved and found; nothing is wrong with the log", () => {
    const found = { id: id("evt.body_found"), t: DIED + 200, type: "sighting", actors: [OWNER, NEIGHBOR, id("phone.owner")], location: id("loc.river_lot"), tags: ["core"], facts: [id("fact.van_at_river_lot")] };
    const raw = rawWith(death(), found);
    expect(problems(raw).filter((p) => p.startsWith("error"))).toEqual([]);
    expect(bakeRaw(raw).knownFrom.get(knowledgeKey(NEIGHBOR, id("fact.van_at_river_lot")))).toBeUndefined();
  });
});

/** The game from its start, with the neighbor known. */
function knowing(rt: ReturnType<typeof toyRuntime>) {
  const s = run(rt, []);
  return { ...s, player: { ...s.player, knownEntities: [...s.player.knownEntities, NEIGHBOR].sort() } } as typeof s;
}

describe("a death while the player is at it", () => {
  const raw = toyRaw();
  const schedule = raw.files.find((f) => f.path.startsWith("behaviors/") && "schedule" in (f.data as object))!;
  (schedule.data as { schedule: object[] }).schedule.push({
    id: id("sched.owner_dies"),
    at: 300,
    description: "The owner has an accident.",
    effects: [{ type: "appendEvents", events: [{ id: id("evt.owner_dies"), offset: 0, type: "death", actors: [OWNER, id("phone.owner")], location: id("loc.bakery"), payload: { deceased: OWNER }, tags: ["core"] }] }],
  });
  const rt = toyRuntime(raw);

  it("ends their availability from then on", () => {
    const early = run(rt, [I(OWNER), { type: "interview_end" }]);
    expect(early.player.interviews).toHaveLength(1);
    const late = run(rt, [WAIT(400), I(OWNER)]);
    expect(late.player.interviews).toHaveLength(0);
    expect(late.player.log.at(-1)).toMatchObject({ result: "unreachable" });
  });

  it("is checked in the baseline run", () => {
    const calls = JSON.parse(JSON.stringify(raw)) as RawCaseFiles;
    const list = (calls.files.find((f) => f.path === schedule.path)!.data as { schedule: object[] }).schedule;
    list.push({ id: id("sched.owner_calls"), at: 600, description: "The owner calls in.", effects: [{ type: "appendEvents", events: [{ id: id("evt.owner_calls"), offset: 0, type: "call", actors: [OWNER, id("phone.owner"), EMPLOYEE, id("phone.employee")], tags: ["core"] }] }] });
    expect(problems(raw).filter((p) => p.startsWith("error"))).toEqual([]);
    expect(problems(calls)).toContainEqual(expect.stringMatching(/^error: .*actors\[0\]: case-000:char\.owner takes part in "call".*but is dead from/));
  });
});

describe("mistakes with the dead are found", () => {
  it("acting, learning or dying again", () => {
    const talk = { id: id("evt.late_talk"), t: DIED + 10, type: "conversation", actors: [NEIGHBOR, EMPLOYEE], location: id("loc.river_lot"), tags: ["background"] };
    expect(problems(rawWith(death(), talk))).toContainEqual(expect.stringMatching(/^error: events\[\d+\]\.actors\[0\]: case-000:char\.neighbor takes part in "conversation" .* but is dead from/));
    expect(problems(rawWith(death(), death({ id: id("evt.again"), t: DIED + 30 })))).toContainEqual(expect.stringMatching(/^error: .*dies twice/));
    // What they know comes from the morning they saw the van: dead by then, they can't know it.
    expect(problems(rawWith(death({ t: -500 })))).toContainEqual(expect.stringMatching(/^error: .*char\.neighbor knows .* but has no source: .*dead from/));
  });

  it("a phone nobody accounts for is a warning", () => {
    expect(problems(rawWith(death({ actors: [NEIGHBOR] })))).toContainEqual(expect.stringMatching(/^warning: .*nothing says where their phone was/));
    expect(problems(rawWith(death({ actors: [NEIGHBOR], location: undefined })))).toContainEqual(expect.stringMatching(/^warning: .*Nothing says where case-000:char\.neighbor dies/));
  });

  it("the one who dies is an actor", () => {
    expect(formatErrors(loadErrors(rawWith(death({ actors: [P_NEIGHBOR] }))))).toMatch(/payload\.deceased: "case-000:char\.neighbor" must also be listed in actors/);
  });
});
