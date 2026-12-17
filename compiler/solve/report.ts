import type { BakedCase } from "../../engine/bake/bake";
import { caseTimeFormatter } from "../../engine/model/calendar";
import type { BestRun, CheckName, Solution } from "./solve";

/** What `case:solve` prints. It names hidden facts: for authors only. */

const CHECKS: Readonly<Record<CheckName, string>> = {
  two_ways: "Two ways",
  lawful: "Lawful",
  best_ending: "Best ending",
  red_herring: "Red herrings",
  lie: "Lies",
  mistake: "Mistakes",
  false_tip: "False tips",
  absence: "Checks that find nothing",
  pointer: "Pointers",
};

export function formatSolution(b: BakedCase, s: Solution): string {
  const t = caseTimeFormatter(b.manifest);
  const out = [`${b.manifest.id} "${b.manifest.title}": ${s.survey.tried} things tried, ${s.replays} runs played`, ""];
  for (const f of s.facts) {
    out.push(`${f.fact} (${f.importance})`);
    if (f.routes.length === 0) out.push("  no way to prove it");
    f.routes.forEach((r, i) => out.push(`  route ${i + 1}, by ${t(r.at)}: ${r.leads.join(" → ") || "comes by itself"}`));
    if (f.hangsOn.length > 0) out.push(`  hangs on: ${f.hangsOn.join(", ")}`);
  }
  out.push("");
  const run = (name: string, r: BestRun | undefined) => {
    const critical = s.facts.filter((f) => f.importance === "critical").length;
    out.push(r ? `Best ending, ${name}: reached by ${t(r.at)} with ${r.leads.length} leads${r.state.player.filedAt === undefined ? "" : `, ${r.proven} of ${Math.max(critical, r.proven)} main facts proven`}` : `Best ending, ${name}: not reached`);
  };
  run("counters as they start", s.best.calm);
  run("every counter at its highest", s.best.tense);
  out.push("");
  for (const [check, label] of Object.entries(CHECKS) as [CheckName, string][]) {
    const found = s.problems.filter((p) => p.check === check);
    out.push(`${found.some((p) => p.severity === "error") ? "✗" : found.length > 0 ? "!" : "✓"} ${label}`);
    for (const p of found) out.push(`    ${p.severity}: ${p.about}: ${p.message}`);
  }
  return out.join("\n");
}
