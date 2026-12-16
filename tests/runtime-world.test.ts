import { describe, expect, it } from "vitest";
import type { CtrId, EntityId, SchedId } from "../engine/model/ids";
import { RuntimeError, startGame } from "../engine/runtime/game";
import type { RawCaseFiles } from "../engine/load/case-package";
import { APPEAL, fileData, I, readScript, run, toyRaw, toyRuntime, V, WAIT } from "./helpers";

const NS = "case-000";
const VAN = `${NS}:veh.van` as EntityId;
const ALERT = `${NS}:ctr.alert` as CtrId;
const IMPOUND = `${NS}:sched.van_impounded` as SchedId;
const loc = (s: string) => `${NS}:loc.${s}`;
const rule = (s: string) => `${NS}:rule.${s}`;
const firedTimes = (s: { world: { firedRules: { id: string; at: number }[] } }, id: string) =>
  s.world.firedRules.filter((r) => r.id === id).map((r) => r.at);

/** The toy case plus extra behaviors. */
function withBehaviors(extra: { rules?: unknown[]; schedule?: unknown[] }, mutate?: (raw: RawCaseFiles) => void): RawCaseFiles {
  const raw = toyRaw();
  mutate?.(raw);
  raw.files = [...raw.files, { path: "behaviors/extra.json", data: extra }];
  return raw;
}

/** Removes the toy rules that make a public appeal alarm the employee. */
const calmAppeals = (raw: RawCaseFiles) => {
  const rules = fileData(raw, "behaviors/rules.json").rules as { id: string }[];
  fileData(raw, "behaviors/rules.json").rules = rules.filter((r) => r.id !== rule("appeal_alarms_employee"));
};

describe("scheduled changes", () => {
  it("fire when the clock reaches them, moving things and logging the move", () => {
    const s = run(toyRuntime(), [WAIT(1500)]);
    expect(s.world.scheduleDone[IMPOUND]).toBe("fired");
    expect(s.world.entityLocations[VAN]).toBe(loc("impound_lot"));
    expect(s.world.appendedEvents.map((e) => [e.id, e.t])).toEqual([
      [`${NS}:evt.neighbor_tip`, 600],
      [`${NS}:evt.van_towed_to_impound`, 1440],
    ]);
  });

  it("are skipped when their guard is false at that moment", () => {
    const s = run(toyRuntime(), readScript("case-000-slow"));
    expect(s.world.scheduleDone[IMPOUND]).toBe("skipped");
    expect(s.world.entityLocations[VAN]).toBe(loc("employee_home"));
  });

  it("can be moved earlier by a rule (shiftScheduled)", () => {
    const s = run(toyRuntime(withBehaviors({}, calmAppeals)), [APPEAL, WAIT(900)]);
    expect(s.world.scheduleShifts[IMPOUND]).toBe(-600);
    expect(s.world.appendedEvents.find((e) => e.id === `${NS}:evt.van_towed_to_impound`)!.t).toBe(840);
  });

  it("fire at once when shifted into the past", () => {
    const raw = withBehaviors(
      { rules: [{ id: rule("late_shift"), trigger: { timeAfter: 1000 }, effects: [{ type: "shiftScheduled", target: `${NS}:sched.van_impounded`, by: -900 }] }] },
      calmAppeals,
    );
    const s = run(toyRuntime(raw), [WAIT(1100)]);
    expect(s.world.appendedEvents.find((e) => e.id === `${NS}:evt.van_towed_to_impound`)!.t).toBe(1000);
  });
});

describe("behavior rules", () => {
  it("fire when their trigger becomes true, and effects land after the delay", () => {
    const s = run(toyRuntime(), [I(`${NS}:char.employee`), WAIT(120)]);
    expect(firedTimes(s, rule("employee_moves_van"))).toEqual([15]);
    const move = s.world.appendedEvents.find((e) => e.id === `${NS}:evt.employee_moves_van`)!;
    expect([move.t, move.tEnd]).toEqual([75, 100]);
  });

  it("once-rules fire once; repeatable rules fire on every rising edge", () => {
    const s = run(toyRuntime(), readScript("case-000-slow"));
    expect(firedTimes(s, rule("employee_alarmed_by_interview"))).toEqual([15]);
    expect(firedTimes(s, rule("employee_calls_owner"))).toEqual([15, 30]);
    expect(s.world.counters[ALERT]).toBe(1);
  });

  it("events appended by repeatable rules get unique ids per firing", () => {
    const s = run(toyRuntime(), readScript("case-000-slow"));
    const calls = s.world.appendedEvents.filter((e) => e.type === "call").map((e) => [e.id, e.t]);
    expect(calls).toEqual([
      [`${NS}:evt.employee_calls_owner.n1`, 35],
      [`${NS}:evt.employee_calls_owner.n2`, 50],
    ]);
  });

  it("eventOccurred on a repeatable template matches its instances", () => {
    const raw = withBehaviors({
      rules: [{ id: rule("heard_a_call"), trigger: { eventOccurred: `${NS}:evt.employee_calls_owner` }, effects: [{ type: "adjustCounter", counter: ALERT, delta: 1 }] }],
    });
    const s = run(toyRuntime(raw), [I(`${NS}:char.employee`), WAIT(30)]);
    expect(firedTimes(s, rule("heard_a_call"))).toEqual([35]);
  });

  it("withinLast: 0 counts each action once, and counters clamp at their bounds", () => {
    const s = run(toyRuntime(withBehaviors({}, (raw) => (fileData(raw, "behaviors/rules.json").rules[3].delay = 99999))), [APPEAL, APPEAL]);
    expect(firedTimes(s, rule("appeal_alarms_employee"))).toEqual([60, 120]);
    expect(s.world.counters[ALERT]).toBe(3); // 0 + 2 + 2, max 3
  });

  it("escalation: a rule gated on an earlier rule fires in the same instant", () => {
    const s = run(toyRuntime(), [APPEAL]);
    expect(firedTimes(s, rule("employee_moves_van"))).toEqual([60]);
    expect(firedTimes(s, rule("van_sold"))).toEqual([60]);
    expect(s.world.pendingEffects.map((p) => [p.rule, p.dueAt])).toEqual([
      [rule("employee_moves_van"), 120],
      [rule("van_sold"), 180],
    ]);
  });

  it("campaign flags are tested at T0", () => {
    const rt = toyRuntime(toyRaw(), undefined, { flags: { "campaign:flag.toy_employee_warned_before": true } });
    const s = startGame(rt, { campaign: { flags: { "campaign:flag.toy_employee_warned_before": true } } });
    expect(firedTimes(s, rule("prior_warning"))).toEqual([0]);
    expect(firedTimes(s, rule("employee_moves_van"))).toEqual([0]);
    expect(s.world.counters[ALERT]).toBe(1);
  });

  it("edge triggering settles a simple ping-pong: a rule must be seen false before it fires again", () => {
    const raw = withBehaviors({
      rules: [
        { id: rule("up"), once: false, trigger: { counterBelow: [ALERT, 1] }, effects: [{ type: "adjustCounter", counter: ALERT, delta: 1 }] },
        { id: rule("down"), once: false, trigger: { counterAtLeast: [ALERT, 1] }, effects: [{ type: "adjustCounter", counter: ALERT, delta: -1 }] },
      ],
    });
    const s = startGame(toyRuntime(raw));
    expect(firedTimes(s, rule("up"))).toEqual([0]);
    expect(firedTimes(s, rule("down"))).toEqual([0]);
  });

  it("rules that keep re-triggering each other are an error, not a hang", () => {
    const adjust = (delta: number) => [{ type: "adjustCounter", counter: ALERT, delta }];
    const raw = withBehaviors({
      rules: [
        { id: rule("a_down"), once: false, trigger: { counterAtLeast: [ALERT, 2] }, effects: adjust(-2) },
        { id: rule("b_up"), once: false, trigger: { counterAtLeast: [ALERT, 1] }, effects: adjust(1) },
        { id: rule("c_start"), once: false, trigger: { counterBelow: [ALERT, 1] }, effects: adjust(1) },
      ],
    });
    expect(() => startGame(toyRuntime(raw))).toThrow(/rules keep triggering each other/);
    expect(() => startGame(toyRuntime(raw))).toThrow(RuntimeError);
  });

  it("time-window triggers fire exactly at their boundary, not at the next player action", () => {
    const raw = withBehaviors({ rules: [{ id: rule("at_noon"), trigger: { timeAfter: 300 }, effects: [{ type: "adjustCounter", counter: ALERT, delta: 1 }] }] });
    const s = run(toyRuntime(raw), [V(loc("bakery")), WAIT(1000)]);
    expect(firedTimes(s, rule("at_noon"))).toEqual([300]);
  });
});
