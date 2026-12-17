import { describe, expect, it } from "vitest";
import { evaluate, type ConditionContext } from "../engine/conditions/evaluate";
import { collectRefs } from "../engine/conditions/refs";
import { CONDITION_OPERATORS, Condition, type EvidenceMatch } from "../engine/model/condition";

const NS = "case-000";
const id = (kind: string, slug: string) => `${NS}:${kind}.${slug}`;

/** One example of every operator (all must parse). */
const EXAMPLES: Record<string, unknown> = {
  hasEvidenceMatching: {
    hasEvidenceMatching: { establishesFact: id("fact", "x"), category: "cctv", subtype: "vehicle", source: id("src", "cam"), shows: id("veh", "van"), eventTime: { after: -60, before: 0 }, legalBasisIn: ["consent"] },
  },
  knowsEntity: { knowsEntity: id("veh", "van") },
  visited: { visited: id("loc", "lot") },
  timeBefore: { timeBefore: 1440 },
  timeAfter: { timeAfter: -60 },
  counterAtLeast: { counterAtLeast: [id("ctr", "alert"), 2] },
  counterBelow: { counterBelow: [id("ctr", "alert"), 2] },
  eventOccurred: { eventOccurred: { id: id("evt", "sold"), before: 100 } },
  ruleFired: { ruleFired: id("rule", "moved") },
  actionTaken: { actionTaken: { id: id("act", "interview"), target: id("char", "e"), minCount: 2 } },
  stance: { stance: { character: id("char", "e"), axis: "cooperation", atLeast: 2 } },
  personFound: { personFound: id("char", "e") },
  inCustody: { inCustody: id("char", "e") },
  established: { established: id("fact", "x") },
  reported: { reported: { grade: "unsupported", reason: "too_few", fact: id("fact", "x") } },
  improper: { improper: { reason: "no_authority", minCount: 2 } },
  requestNote: { requestNote: { code: "overwritten", target: id("src", "cam") } },
  entityAt: { entityAt: [id("veh", "van"), id("loc", "lot")] },
  campaignFlag: { campaignFlag: "campaign:flag.warned" },
  all: { all: [{ timeAfter: 0 }] },
  any: { any: [{ timeAfter: 0 }, { not: { timeAfter: 0 } }] },
  not: { not: { visited: id("loc", "lot") } },
};

describe("Condition parsing", () => {
  it("has an example for every operator", () => {
    expect(Object.keys(EXAMPLES).sort()).toEqual([...CONDITION_OPERATORS].sort());
  });

  it.each(Object.entries(EXAMPLES))("parses %s", (_op, input) => {
    const r = Condition.safeParse(input);
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
    expect(r.data).toEqual(input);
  });

  it("accepts string shorthand and object form for history operators", () => {
    expect(Condition.safeParse({ eventOccurred: id("evt", "x") }).success).toBe(true);
    expect(Condition.safeParse({ ruleFired: { id: id("rule", "x"), after: 0 } }).success).toBe(true);
    expect(Condition.safeParse({ actionTaken: id("act", "x") }).success).toBe(true);
  });

  const reject = (input: unknown) => {
    const r = Condition.safeParse(input);
    expect(r.success).toBe(false);
    return r.error!.issues;
  };

  it("rejects non-objects, empty objects and multi-key objects", () => {
    reject(null);
    reject("timeAfter");
    reject([{ timeAfter: 0 }]);
    expect(reject({})[0]!.message).toMatch(/Empty condition/);
    expect(reject({ timeAfter: 0, timeBefore: 10 })[0]!.message).toMatch(/exactly one operator key/);
  });

  it("rejects unknown operators by name", () => {
    const issues = reject({ hasEvidnce: id("ev", "x") });
    expect(issues[0]!.message).toMatch(/Unknown condition operator "hasEvidnce"/);
    expect(issues[0]!.path).toEqual(["hasEvidnce"]);
  });

  it("rejects hasEvidence (evidence ids exist only at runtime) and points to hasEvidenceMatching", () => {
    expect(reject({ hasEvidence: id("ev", "x") })[0]!.message).toMatch(/hasEvidenceMatching/);
  });

  it("points errors at the exact operand, through nesting", () => {
    const issues = reject({ all: [{ timeAfter: 0 }, { not: { counterAtLeast: ["case-000:loc.wrong", 2] } }] });
    expect(issues[0]!.path).toEqual(["all", 1, "not", "counterAtLeast", 0]);
  });

  it("validates operands", () => {
    reject({ timeAfter: 1.5 }); // whole minutes only
    reject({ counterAtLeast: [id("ctr", "a")] }); // missing threshold
    reject({ entityAt: [id("veh", "van"), id("char", "notaplace")] }); // second must be a location
    reject({ all: [] }); // empty combinator
    reject({ hasEvidenceMatching: {} }); // needs at least one field
    reject({ hasEvidenceMatching: { eventTime: {} } }); // a window needs a bound
    reject({ hasEvidenceMatching: { evidenceId: id("ev", "x") } }); // strict
    reject({ actionTaken: { id: id("act", "x"), minCount: 0 } });
    reject({ actionTaken: { id: id("act", "x"), extra: true } }); // strict
    reject({ campaignFlag: "case-000:char.x" });
  });
});

// ---------- Evaluation ----------

interface FakeState {
  now: number;
  matching: (m: EvidenceMatch) => boolean;
  known: string[];
  visited: string[];
  counters: Record<string, number>;
  events: Record<string, number[]>;
  rules: Record<string, number[]>;
  /** key: `actId` or `actId|target` */
  actions: { id: string; target?: string; at: number }[];
  locations: Record<string, string>;
  flags: string[];
  /** key: `charId|axis` */
  stances: Record<string, number>;
  /** charId → when. */
  found: Record<string, number>;
  custody: string[];
  established: string[];
  /** Why each finding in the report isn't supported; undefined for one that is. */
  reported: (string | undefined)[];
  improper: string[];
  notes: string[];
}

function fakeContext(over: Partial<FakeState> = {}): ConditionContext {
  const s: FakeState = {
    now: 0,
    matching: () => false,
    known: [],
    visited: [],
    counters: {},
    events: {},
    rules: {},
    actions: [],
    locations: {},
    flags: [],
    stances: {},
    found: {},
    custody: [],
    established: [],
    reported: [],
    improper: [],
    notes: [],
    ...over,
  };
  return {
    now: () => s.now,
    hasEvidenceMatching: (m) => s.matching(m),
    knowsEntity: (x) => s.known.includes(x),
    visited: (x) => s.visited.includes(x),
    counter: (x) => s.counters[x] ?? 0,
    eventTimes: (x) => s.events[x] ?? [],
    ruleFiredTimes: (x) => s.rules[x] ?? [],
    actionTimes: (x, target) => s.actions.filter((a) => a.id === x && (target === undefined || a.target === target)).map((a) => a.at),
    entityLocation: (x) => s.locations[x] as never,
    campaignFlag: (x) => s.flags.includes(x),
    stance: (x, axis) => s.stances[`${x}|${axis}`] ?? 0,
    foundTimes: (x) => (s.found[x] === undefined ? [] : [s.found[x]]),
    inCustody: (x) => s.custody.includes(x),
    established: (x) => s.established.includes(x),
    reported: (m) => s.reported.filter((r) => (m.grade === undefined || (r === undefined) === (m.grade === "supported")) && (m.reason === undefined || r === m.reason)).length,
    improper: (m) => s.improper.filter((r) => m.reason === undefined || r === m.reason).length,
    requestNotes: (m) => s.notes.filter((n) => n === m.code).length,
  };
}

const ev = (input: unknown, ctx: ConditionContext) => evaluate(Condition.parse(input), ctx);

describe("Condition evaluation", () => {
  it("time: timeBefore is exclusive, timeAfter inclusive", () => {
    const at = (now: number) => fakeContext({ now });
    expect(ev({ timeBefore: 10 }, at(9))).toBe(true);
    expect(ev({ timeBefore: 10 }, at(10))).toBe(false);
    expect(ev({ timeAfter: 10 }, at(10))).toBe(true);
    expect(ev({ timeAfter: 10 }, at(9))).toBe(false);
  });

  it("counters: atLeast / below, missing counters read as 0", () => {
    const ctx = fakeContext({ counters: { [id("ctr", "a")]: 2 } });
    expect(ev({ counterAtLeast: [id("ctr", "a"), 2] }, ctx)).toBe(true);
    expect(ev({ counterAtLeast: [id("ctr", "a"), 3] }, ctx)).toBe(false);
    expect(ev({ counterBelow: [id("ctr", "a"), 3] }, ctx)).toBe(true);
    expect(ev({ counterBelow: [id("ctr", "a"), 2] }, ctx)).toBe(false);
    expect(ev({ counterBelow: [id("ctr", "missing"), 1] }, ctx)).toBe(true);
  });

  it("stance: atLeast / below on one axis", () => {
    const ctx = fakeContext({ stances: { [`${id("char", "a")}|trust`]: 2 } });
    const stance = (over: object) => ({ stance: { character: id("char", "a"), axis: "trust", ...over } });
    expect(ev(stance({ atLeast: 2 }), ctx)).toBe(true);
    expect(ev(stance({ atLeast: 3 }), ctx)).toBe(false);
    expect(ev(stance({ below: 3 }), ctx)).toBe(true);
    expect(ev(stance({ atLeast: 1, below: 2 }), ctx)).toBe(false);
    expect(Condition.safeParse(stance({})).success).toBe(false);
    expect(Condition.safeParse(stance({ atLeast: 1, axis: "mood" })).success).toBe(false);
  });

  it("player knowledge: evidence matching, known entities, visited", () => {
    const ctx = fakeContext({
      matching: (m) => m.establishesFact === id("fact", "x"),
      known: [id("veh", "van")],
      visited: [id("loc", "lot")],
    });
    expect(ev({ hasEvidenceMatching: { establishesFact: id("fact", "x") } }, ctx)).toBe(true);
    expect(ev({ hasEvidenceMatching: { establishesFact: id("fact", "y") } }, ctx)).toBe(false);
    expect(ev({ knowsEntity: id("veh", "van") }, ctx)).toBe(true);
    expect(ev({ visited: id("loc", "lot") }, ctx)).toBe(true);
    expect(ev({ visited: id("loc", "home") }, ctx)).toBe(false);
  });

  it("history: windows are before-exclusive, after-inclusive", () => {
    const ctx = fakeContext({ events: { [id("evt", "x")]: [100] }, rules: { [id("rule", "r")]: [50] } });
    expect(ev({ eventOccurred: id("evt", "x") }, ctx)).toBe(true);
    expect(ev({ eventOccurred: id("evt", "never") }, ctx)).toBe(false);
    expect(ev({ eventOccurred: { id: id("evt", "x"), before: 100 } }, ctx)).toBe(false);
    expect(ev({ eventOccurred: { id: id("evt", "x"), before: 101 } }, ctx)).toBe(true);
    expect(ev({ eventOccurred: { id: id("evt", "x"), after: 100 } }, ctx)).toBe(true);
    expect(ev({ eventOccurred: { id: id("evt", "x"), after: 101 } }, ctx)).toBe(false);
    expect(ev({ ruleFired: { id: id("rule", "r"), after: 0, before: 60 } }, ctx)).toBe(true);
    expect(ev({ ruleFired: { id: id("rule", "r"), before: 50 } }, ctx)).toBe(false);
  });

  it("actionTaken: target, window and minCount", () => {
    const ctx = fakeContext({
      actions: [
        { id: id("act", "interview"), target: id("char", "a"), at: 10 },
        { id: id("act", "interview"), target: id("char", "b"), at: 20 },
        { id: id("act", "interview"), target: id("char", "a"), at: 30 },
      ],
    });
    const act = id("act", "interview");
    expect(ev({ actionTaken: act }, ctx)).toBe(true);
    expect(ev({ actionTaken: id("act", "appeal") }, ctx)).toBe(false);
    expect(ev({ actionTaken: { id: act, target: id("char", "b") } }, ctx)).toBe(true);
    expect(ev({ actionTaken: { id: act, target: id("char", "c") } }, ctx)).toBe(false);
    expect(ev({ actionTaken: { id: act, target: id("char", "a"), minCount: 2 } }, ctx)).toBe(true);
    expect(ev({ actionTaken: { id: act, target: id("char", "a"), minCount: 3 } }, ctx)).toBe(false);
    expect(ev({ actionTaken: { id: act, minCount: 3 } }, ctx)).toBe(true);
    expect(ev({ actionTaken: { id: act, target: id("char", "a"), before: 30, minCount: 2 } }, ctx)).toBe(false);
  });

  it("entityAt uses the current location", () => {
    const ctx = fakeContext({ locations: { [id("veh", "van")]: id("loc", "impound") } });
    expect(ev({ entityAt: [id("veh", "van"), id("loc", "impound")] }, ctx)).toBe(true);
    expect(ev({ entityAt: [id("veh", "van"), id("loc", "lot")] }, ctx)).toBe(false);
    expect(ev({ entityAt: [id("veh", "unknown"), id("loc", "lot")] }, ctx)).toBe(false);
  });

  it("campaignFlag is false unless set", () => {
    expect(ev({ campaignFlag: "campaign:flag.x" }, fakeContext())).toBe(false);
    expect(ev({ campaignFlag: "campaign:flag.x" }, fakeContext({ flags: ["campaign:flag.x"] }))).toBe(true);
  });

  it("combinators nest", () => {
    const ctx = fakeContext({ now: 50, counters: { [id("ctr", "a")]: 1 } });
    const cond = {
      all: [
        { timeAfter: 0 },
        { any: [{ counterAtLeast: [id("ctr", "a"), 5] }, { not: { timeAfter: 100 } }] },
        { not: { any: [{ visited: id("loc", "x") }, { knowsEntity: id("veh", "y") }] } },
      ],
    };
    expect(ev(cond, ctx)).toBe(true);
    expect(ev(cond, fakeContext({ now: 150, counters: { [id("ctr", "a")]: 1 } }))).toBe(false);
    expect(ev(cond, fakeContext({ now: 150, counters: { [id("ctr", "a")]: 5 } }))).toBe(true);
  });
});

describe("collectRefs", () => {
  it("lists every id with its path and role", () => {
    const cond = Condition.parse({
      all: [
        { hasEvidenceMatching: { establishesFact: id("fact", "x"), category: "cctv" } },
        { not: { entityAt: [id("veh", "van"), id("loc", "lot")] } },
        { actionTaken: { id: id("act", "interview"), target: id("char", "e") } },
        { counterBelow: [id("ctr", "a"), 1] },
        { timeAfter: 0 },
      ],
    });
    expect(collectRefs(cond, ["trigger"])).toEqual([
      { id: id("fact", "x"), role: "id", path: ["trigger", "all", 0, "hasEvidenceMatching", "establishesFact"] },
      { id: "cctv", role: "subsystem", path: ["trigger", "all", 0, "hasEvidenceMatching", "category"] },
      { id: id("veh", "van"), role: "id", path: ["trigger", "all", 1, "not", "entityAt", 0] },
      { id: id("loc", "lot"), role: "location", path: ["trigger", "all", 1, "not", "entityAt", 1] },
      { id: id("act", "interview"), role: "id", path: ["trigger", "all", 2, "actionTaken", "id"] },
      { id: id("char", "e"), role: "id", path: ["trigger", "all", 2, "actionTaken", "target"] },
      { id: id("ctr", "a"), role: "id", path: ["trigger", "all", 3, "counterBelow", 0] },
    ]);
  });
});

describe("withinLast (relative windows, milestone 3)", () => {
  it("parses on events, rules and actions, but not mixed with before/after", () => {
    expect(Condition.safeParse({ actionTaken: { id: "campaign:act.interview", withinLast: 0 } }).success).toBe(true);
    expect(Condition.safeParse({ eventOccurred: { id: "case-000:evt.x", withinLast: 30 } }).success).toBe(true);
    expect(Condition.safeParse({ ruleFired: { id: "case-000:rule.x", withinLast: 60 } }).success).toBe(true);
    expect(Condition.safeParse({ ruleFired: { id: "case-000:rule.x", withinLast: 60, after: 0 } }).success).toBe(false);
    expect(Condition.safeParse({ actionTaken: { id: "campaign:act.interview", withinLast: -1 } }).success).toBe(false);
  });

  it("means [now − n, now]", () => {
    const at = (now: number) => fakeContext({ now, actions: [{ id: "campaign:act.interview", at: 100 }] });
    const c = { actionTaken: { id: "campaign:act.interview", withinLast: 30 } };
    expect(ev(c, at(100))).toBe(true);
    expect(ev(c, at(130))).toBe(true);
    expect(ev(c, at(131))).toBe(false);
    expect(ev({ actionTaken: { id: "campaign:act.interview", withinLast: 0 } }, at(100))).toBe(true);
    expect(ev({ actionTaken: { id: "campaign:act.interview", withinLast: 0 } }, at(101))).toBe(false);
  });
});
