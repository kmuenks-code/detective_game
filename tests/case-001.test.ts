import { describe, expect, it } from "vitest";
import { checkCase, loadAndBake } from "../compiler/check-case";
import { findCopresence } from "../compiler/validate/copresence";
import { baselineRun, validateRun, withRunEvents } from "../compiler/validate/run";
import { makeRuntime } from "../engine/runtime/game";
import { readScript, run } from "./helpers";

/**
 * Case 001 as data (milestone 3b): the bible's ground truth must load, bake and validate on any
 * seed, and its threat clock must play out as the bible describes. A data test, not an engine
 * fixture: engine tests use case-000.
 */

const CASE_DIR = "cases/case-001";
const ns = (s: string) => `case-001:${s}`;
const STRIKE = ns("outcome.strike");

describe("case 001 (truth stress test)", () => {
  const baked = loadAndBake(CASE_DIR);

  it("loads with the Bellwether setting, bakes and validates clean on its seed and five others", () => {
    const report = checkCase(CASE_DIR, undefined, { seeds: 5 });
    expect(report.errors, report.text).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(baked.setting?.id).toBe("bellwether");
  });

  it("expands the scheme into about two forged fills a week for 14 months", () => {
    const fills = baked.events.filter((e) => e.id.startsWith(ns("evt.forged_fill.s")));
    expect(fills.length).toBe(118);
    // Every fill has its pickup, Route 9 pass and next-day deposit.
    for (const tpl of ["evt.forged_pickup.s", "evt.forged_pickup_route9.s", "evt.pruitt_cash_deposit.s"]) {
      expect(baked.events.filter((e) => e.id.startsWith(ns(tpl))).length).toBe(118);
    }
  });

  it("keeps the lie budget to the four lies told to the player", () => {
    const lies = [...baked.characters.values()].flatMap((c) => c.knowledge.filter((k) => k.disclosure.lieWith));
    expect(lies).toHaveLength(4);
  });

  it("has no unreviewed co-presence in the baseline run", () => {
    expect(findCopresence(withRunEvents(baked, baselineRun(baked)))).toEqual([]);
  });

  const play = (script: string) => {
    const rt = makeRuntime(baked);
    const s = run(rt, readScript(script));
    expect(validateRun(baked, s)).toEqual([]);
    const fired = new Set<string>(s.world.firedRules.map((r) => r.id));
    const suspicion = (s.world.counters as Record<string, number>)[ns("ctr.suspicion")];
    return { s, fired, suspicion };
  };

  it("idle: Stage 1 at T+24, tail on the Day 3 run, strike about T+64", () => {
    const { s, fired } = play("case-001-idle");
    expect(s.player.ended).toMatchObject({ at: 3842, outcome: STRIKE });
    expect(fired.has(ns("rule.tail_day3"))).toBe(true);
    expect(fired.has(ns("rule.tail_day2"))).toBe(false);
    expect(fired.has(ns("rule.lyle_tip"))).toBe(false);
  });

  it("loud: an early appeal brings Stage 1 at once, the Day 2 tail, Lyle's tip and a strike about T+40", () => {
    const { s, fired, suspicion } = play("case-001-loud");
    expect(s.player.ended).toMatchObject({ at: 2402, outcome: STRIKE });
    expect(fired.has(ns("rule.tail_day2"))).toBe(true);
    expect(fired.has(ns("rule.lyle_tip"))).toBe(true);
    expect(suspicion).toBe(2);
  });

  it("quiet: nothing alarms Wade, so the default clock runs (the cabin can't be reached before milestone 8)", () => {
    const { s, suspicion } = play("case-001-quiet");
    expect(suspicion).toBe(0);
    expect(s.player.ended).toMatchObject({ at: 3842, outcome: STRIKE });
  });
});
