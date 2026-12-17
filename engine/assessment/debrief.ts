import type { FindingGrade } from "../model/grade";
import type { CaseEnd } from "../model/state";
import type { GameTime } from "../model/time";
import type { Sim } from "../runtime/sim";

/**
 * What the player reads once the case is over (DESIGN §6.7). It hints and never spoils: nothing here
 * says what was true, why a finding isn't supported, or which hint comes from what.
 */
export interface Debrief {
  /** How the case closed: something happened, the clock ran out, or the player filed their report. */
  by: CaseEnd["by"];
  at: GameTime;
  /** Absent after a time-out until the report is filed: it can still decide the ending. */
  ending?: string;
  /** Once the report is filed. */
  report?: {
    filedAt: GameTime;
    overall: string;
    findings: { id: string; grade: FindingGrade }[];
    /** How many important matters the report says nothing about. */
    missing: number;
    hints: string[];
  };
}

export function debrief(sim: Sim): Debrief | undefined {
  const { player } = sim.s;
  const end = player.ended;
  if (!end) return undefined;
  const rules = sim.b.worldRules.assessment;
  const a = sim.assessment();
  const out: Debrief = { by: end.by, at: end.at };
  // Without assessment rules there is no report to wait for.
  if (a || !rules || end.by === "event") out.ending = sim.b.outcomes.find((o) => o.id === end.outcome)?.text ?? rules?.noEnding ?? "The case is closed.";
  if (a && rules && player.filedAt !== undefined) {
    const hints = [...rules.hints, ...sim.b.hints]
      .sort((x, y) => y.priority - x.priority)
      .filter((h) => sim.holds(h.when))
      .map((h) => h.text);
    out.report = {
      filedAt: player.filedAt,
      overall: rules.overall[a.overall],
      findings: a.findings.map(({ id, grade }) => ({ id, grade })),
      missing: a.missing,
      hints: [...new Set(hints)].slice(0, rules.maxHints),
    };
  }
  return out;
}
