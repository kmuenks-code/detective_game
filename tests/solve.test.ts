import { describe, expect, it } from "vitest";
import { formatSolution } from "../compiler/solve/report";
import { solveCase, type Solution } from "../compiler/solve/solve";
import { validateRun } from "../compiler/validate/run";
import type { RawCaseFiles } from "../engine/load/case-package";
import { gameHash, makeRuntime } from "../engine/runtime/game";
import { bakeRaw, expectNoErrors, fileData, formatErrors, loadErrors, loadWorldRules, rulesCopy, run, toyRaw } from "./helpers";

/** The solvability checker (docs/CASE_AUTHORING.md §12.5), on the toy case as it is and broken one way at a time. */

const NS = "case-000";
const id = (s: string) => `${NS}:${s}`;
const [NEIGHBOR, OWNER] = [id("char.neighbor"), id("char.owner")];

type Change = (raw: RawCaseFiles) => void;
const solve = (change: Change = () => undefined, rules = loadWorldRules()): Solution => {
  const raw = toyRaw();
  change(raw);
  return solveCase(bakeRaw(raw, { rules }));
};
const errors = (s: Solution) => s.problems.filter((p) => p.severity === "error").map((p) => [p.check, p.about]);
const byId = (raw: RawCaseFiles, file: string, list: string, what: string) => fileData(raw, file)[list].find((x: { id: string }) => x.id === id(what));
const fact = (raw: RawCaseFiles, what: string) => byId(raw, "truth/facts.json", "facts", `fact.${what}`);

describe("a case that can be solved", () => {
  const baked = bakeRaw();
  const rt = makeRuntime(baked);
  const solution = solveCase(baked);

  it("passes: each main fact in two ways, and the best ending whatever the counters", () => {
    expect(errors(solution)).toEqual([]);
    expect(solution.ok).toBe(true);
    for (const f of solution.facts.filter((x) => x.importance === "critical")) {
      expect(f.routes.length, f.fact).toBeGreaterThanOrEqual(2);
      expect(f.hangsOn).toEqual([]);
    }
    for (const r of [solution.best.calm, solution.best.tense]) expect(r?.state.player.ended?.outcome).toBe(id("outcome.van_recovered"));
  });

  it("every route is a run of the real game, with a log that holds up", () => {
    for (const r of [...solution.facts.flatMap((f) => f.routes), solution.best.calm!]) {
      expect(gameHash(run(rt, r.commands))).toBe(gameHash(r.state));
      expectNoErrors(validateRun(baked, r.state));
    }
  });

  it("a supporting fact that hangs on one lead is only worth a warning", () => {
    expect(solution.problems).toEqual([expect.objectContaining({ severity: "warning", check: "two_ways", about: id("fact.neighbor_not_involved") })]);
  });

  it("the same case gives the same report", () => {
    expect(formatSolution(baked, solveCase(bakeRaw()))).toBe(formatSolution(baked, solution));
  });
});

describe("a case that can't", () => {
  it("a main fact with one way to it", () => {
    const s = solve((raw) => delete byId(raw, "truth/events.json", "events", "evt.van_parked_at_lot").payload);
    expect(errors(s)).toContainEqual(["two_ways", id("fact.van_at_river_lot")]);
    expect(s.facts.find((f) => f.fact === id("fact.van_at_river_lot"))!.hangsOn.join()).toMatch(/Interview: Toy Employee/);
  });

  it("a main fact that records only point to: enough kinds prove it, and then it hangs on each", () => {
    const LOT = id("fact.van_at_river_lot");
    const pointing = (kinds: number) => {
      const rules = rulesCopy();
      rules.assessment!.sentences.find((x) => x.id === "kept_at")!.pointerKinds = kinds;
      return solve((raw) => (fact(raw, "van_at_river_lot").pointers = ["physical", "interviews"].map((category) => ({ category, establishesFact: LOT }))), rules).facts.find((f) => f.fact === LOT)!;
    };
    const two = pointing(2);
    expect(two.routes.length).toBeGreaterThan(0);
    expect(two.hangsOn.join()).toMatch(/Interview: Toy Employee/);
    expect(pointing(3).routes).toEqual([]);
  });

  it("warns about a pointer that nothing matches", () => {
    const s = solve((raw) => (fact(raw, "employee_took_van").pointers = [{ category: "cctv", derivedFromEvent: id("evt.rent_reminder") }]));
    expect(s.problems).toContainEqual(expect.objectContaining({ check: "pointer", severity: "warning" }));
  });

  it("a deadline nobody can make", () => {
    const s = solve((raw) => {
      const { outcomes } = fileData(raw, "manifest.json");
      outcomes.find((o: { id: string }) => o.id === id("outcome.time_up")).trigger = { timeAfter: 20 };
      outcomes.find((o: { id: string }) => o.id === id("outcome.time_up")).priority = 40;
    });
    expect(errors(s)).toContainEqual(["best_ending", id("outcome.van_recovered")]);
    expect(s.best.calm).toBeUndefined();
  });

  it("a fact that only improper records show", () => {
    const rules = rulesCopy();
    // No court would hear it, so it is down to who hands the books over: the employee, who has no say over them.
    rules.legal.justification.subpoena!.minCitations = 1000;
    const s = solve((raw) => {
      const facts = fileData(raw, "truth/facts.json").facts;
      facts.push({ id: id("fact.order_taken"), statement: "The neighbor ordered rolls.", truth: true, importance: "critical" });
      byId(raw, "truth/events.json", "events", "evt.phone_order").facts = [id("fact.order_taken")];
      const owner = byId(raw, "world/characters.json", "characters", "char.owner");
      owner.consentAuthority = owner.consentAuthority.filter((a: { subsystem: string }) => a.subsystem !== "business_records");
    }, rules);
    expect(errors(s)).toEqual([["lawful", id("fact.order_taken")]]);
  });

  it("a red herring nobody can clear, a check that finds something, and a false tip with nothing against it", () => {
    const s = solve((raw) => {
      byId(raw, "world/characters.json", "characters", "char.neighbor").caseRole = "red_herring";
      fileData(raw, "truth/events.json").events.push({ id: id("evt.neighbor_buys_another"), t: -600, type: "ticket_purchase", actors: [NEIGHBOR, id("phone.neighbor")], location: id("loc.bus_station"), payload: { passenger: NEIGHBOR, route: "Capital", departs: "D1 09:40", price: 18.5, payment: "cash" }, tags: ["background"] });
      fileData(raw, "truth/facts.json").facts.push({ id: id("fact.van_in_capital"), statement: "The van was seen in the capital.", truth: false, importance: "none" });
      byId(raw, "behaviors/schedule.json", "schedule", "sched.neighbor_tip").effects[0].events[0].conveys = [id("fact.van_in_capital")];
      fileData(raw, "knowledge/neighbor.json").knowledge[0].entries.push({ factId: id("fact.van_in_capital"), belief: "false", asserts: true, disclosure: { default: "never" } });
    });
    expect(errors(s)).toEqual([
      ["red_herring", NEIGHBOR],
      ["false_tip", id("evt.neighbor_tip")],
      ["absence", id("fact.neighbor_not_involved")],
    ]);
  });

  it("a lie and a mistake only their own word speaks against", () => {
    const s = solve((raw) => {
      fact(raw, "owner_behind_on_rent").about = [];
      const facts = fileData(raw, "truth/facts.json").facts;
      facts.push({ id: id("fact.owner_asleep"), statement: "The owner was asleep.", truth: true, importance: "none", about: [OWNER] });
      facts.push({ id: id("fact.owner_up_late"), statement: "The owner was up late.", truth: false, importance: "none", about: [OWNER] });
      fileData(raw, "truth/events.json").events.push({ id: id("evt.owner_sleeps"), t: -500, type: "conversation", actors: [OWNER], tags: ["background"], facts: [id("fact.owner_asleep")] });
      byId(raw, "world/characters.json", "characters", "char.owner").knowledge.push({ factId: id("fact.owner_asleep"), belief: "distorted", distortion: { timeOffsetMinutes: 30 }, disclosure: { default: "never", lieWith: id("fact.owner_up_late") } });
      fileData(raw, "text/interviews.json").interviews[0].statements.push({ factId: id("fact.owner_asleep"), text: "I was asleep by {time}." }, { factId: id("fact.owner_up_late"), text: "I was up late." });
    });
    expect(errors(s)).toEqual([
      ["lie", OWNER],
      ["mistake", OWNER],
    ]);
  });

  it("no ending marked as the best one", () => {
    const s = solve((raw) => fileData(raw, "manifest.json").outcomes.forEach((o: { goal?: boolean }) => delete o.goal));
    expect(errors(s)).toEqual([["best_ending", NS]]);
  });
});

describe("the fields it reads", () => {
  const errorsOf = (change: Change) => {
    const raw = toyRaw();
    change(raw);
    return formatErrors(loadErrors(raw));
  };

  it("one best ending at most", () => {
    expect(errorsOf((raw) => (fileData(raw, "manifest.json").outcomes[0].goal = true))).toMatch(/one best ending/);
  });

  it("what exposes a false fact is true, and only a false fact needs it", () => {
    const [took, home] = [id("fact.employee_took_van"), id("fact.employee_home_all_night")];
    expect(errorsOf((raw) => (fact(raw, "employee_home_all_night").refutedBy = [took]))).toBe("");
    expect(errorsOf((raw) => (fact(raw, "employee_home_all_night").refutedBy = [home]))).toMatch(/false itself/);
    expect(errorsOf((raw) => (fact(raw, "employee_home_all_night").refutedBy = [id("fact.nothing")]))).toMatch(/fact\.nothing/);
    expect(errorsOf((raw) => (fact(raw, "van_at_river_lot").refutedBy = [took]))).toMatch(/Only a false fact/);
  });
});
