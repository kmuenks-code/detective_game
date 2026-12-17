import { readdirSync } from "node:fs";
import { basename } from "node:path";
import { describe, expect, it } from "vitest";
import { caseDirs, loadAndBake } from "../compiler/check-case";
import { formatSolution } from "../compiler/solve/report";
import { solveCase } from "../compiler/solve/solve";
import { validateRun } from "../compiler/validate/run";
import type { EvidenceView } from "../engine/model/evidence";
import type { EvId } from "../engine/model/ids";
import { citedSupport } from "../engine/runtime/legal";
import { gameHash, makeRuntime, startGame, step } from "../engine/runtime/game";
import { Sim } from "../engine/runtime/sim";
import { expectNoErrors, readScript, run } from "./helpers";

/** Every case in cases/ can be solved (`npm run case:solve`). A full case takes minutes. */

const MINUTES = 60_000;

describe.each(caseDirs())("%s", (dir) => {
  it("can be solved, and the checker misses nothing a script has found", { timeout: 25 * MINUTES }, () => {
    const b = loadAndBake(dir);
    const rt = makeRuntime(b);
    const solution = solveCase(b);
    expect(solution.ok, formatSolution(b, solution)).toBe(true);

    const goal = b.outcomes.find((o) => o.goal)!.id;
    const { calm } = solution.best;
    const again = run(rt, calm!.commands);
    expect(gameHash(again)).toBe(gameHash(calm!.state));
    expect(again.player.ended?.outcome).toBe(goal);
    expectNoErrors(validateRun(b, again));

    // What a record shows, and where it is from: the same may come in other pieces, or say that a post is gone.
    const what = (v: EvidenceView, facts: readonly string[]) => `${v.category}/${v.subtype} ${v.source}: ${[...new Set(facts)].sort().join()}`;
    const found = new Set([...solution.survey.records.values()].map((r) => what(r.view, r.shows)));
    const scripts = readdirSync("tests/fixtures/scripts").filter((f) => f.startsWith(`${basename(dir)}-`));
    for (const name of scripts) {
      let state = startGame(rt);
      for (const c of readScript(basename(name, ".json"))) {
        const r = step(rt, state, c);
        if (r.ok) state = r.state;
      }
      const { evidence } = state.player;
      for (const { id, supports } of citedSupport(new Sim(b, state, rt.resolvers), Object.keys(evidence) as EvId[])) {
        const facts = supports.filter((f) => b.facts.get(f)?.truth);
        if (facts.length > 0) expect(found, name).toContain(what(evidence[id]!.item, facts));
      }
    }
  });
});
