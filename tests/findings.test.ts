import { describe, expect, it } from "vitest";
import { validateBaked } from "../compiler/validate";
import type { RawCaseFiles } from "../engine/load/case-package";
import type { Command } from "../engine/runtime/commands";
import { fromSave, gameHash, step, toSave, type GameState } from "../engine/runtime/game";
import { bakeRaw, fileData, loadErrors, loadRaw, readScript, rulesCopy, run, toyRaw, toyRuntime, V, WAIT } from "./helpers";

/** Writing findings and filing the report (milestone 10), on the toy case. */

const id = (s: string) => `case-000:${s}`;
const VAN = id("veh.van");
const EMPLOYEE = id("char.employee");
const rt = toyRuntime();
/** The street camera's footage in hand, the case still open. */
const open = run(rt, [V(id("loc.main_street")), { type: "act", action: "campaign:act.request_footage", target: id("src.main_st_camera"), window: { from: -480, to: -360 }, citations: [] } as never, { type: "wait", until: "inbox" }]);
const SEEN = Object.values(open.player.evidence).find((e) => e.item.data["plate"] === "TOY-001")!.item.id;
const took = (extra: object = {}) => ({ sentence: "took", answers: { who: [EMPLOYEE], what: [VAN], from: [id("loc.bakery")], when: -415 }, evidence: [SEEN], inReport: true, ...extra });
const add = (finding: object): Command => ({ type: "finding_add", finding }) as never;
const FILE: Command = { type: "file_report" };
const refusal = (s: GameState, c: Command): string => {
  const r = step(rt, s, c);
  return r.ok ? "" : r.errors.join("; ");
};

describe("writing findings", () => {
  it("costs no game time and leaves the world alone", () => {
    const s = run(rt, [add(took()), add({ sentence: "no_part", answers: { who: [id("char.owner")] } })], {}, open);
    expect(s.player.clock).toBe(open.player.clock);
    expect(s.world).toBe(open.world);
    expect(s.player.findings).toMatchObject([
      { id: "f1", sentence: "took", inReport: true, evidence: [SEEN], against: [], checks: [], reasoning: "" },
      { id: "f2", sentence: "no_part", inReport: false, evidence: [] },
    ]);
  });

  it("can be edited and deleted, and ids aren't used twice", () => {
    const two = run(rt, [add(took()), add(took({ inReport: false }))], {}, open);
    const s = run(rt, [{ type: "finding_edit", id: "f1", finding: took({ reasoning: "On film." }) } as never, { type: "finding_delete", id: "f1" } as never, add(took())], {}, two);
    expect(s.player.findings.map((f) => f.id)).toEqual(["f2", "f3"]);
    expect(refusal(s, { type: "finding_delete", id: "f1" } as never)).toMatch(/No finding "f1"/);
  });

  it("is refused if a blank is open or filled with the wrong kind of thing", () => {
    expect(refusal(open, add(took({ sentence: "vanished" })))).toMatch(/no sentence "vanished"/);
    expect(refusal(open, add(took({ answers: { who: [EMPLOYEE] } })))).toMatch(/Fill in/);
    expect(refusal(open, add(took({ answers: { ...took().answers, what: [id("loc.bakery")] } })))).toMatch(/doesn't fit/);
    expect(refusal(open, add(took({ answers: { ...took().answers, what: [VAN, EMPLOYEE] } })))).toMatch(/takes one/);
    expect(refusal(open, add(took({ answers: { ...took().answers, why: [VAN] } })))).toMatch(/no blank "why"/);
    expect(refusal(open, add({ sentence: "accused", answers: { who: [EMPLOYEE], offense: "Jaywalking" } }))).toMatch(/Fill in/);
  });

  it("names only what the player knows, and cites only what they hold", () => {
    expect(refusal(open, add({ sentence: "no_part", answers: { who: [id("obj.ledger")] } }))).toMatch(/You don't know/);
    expect(refusal(open, add(took({ evidence: [id("ev.r9_9")] })))).toMatch(/You don't hold/);
    expect(refusal(open, add(took({ against: [SEEN] })))).toMatch(/both for and against/);
    expect(refusal(open, add(took({ checks: [0] })))).toMatch(/isn't a check that came back/); // a visit
    expect(refusal(open, add(took({ checks: [99] })))).toMatch(/isn't a check that came back/);
    expect(refusal(open, add(took({ checks: [1] })))).toBe(""); // the footage
  });

  it("has limits, so citing everything doesn't work", () => {
    const some = Object.keys(open.player.evidence).slice(0, 9);
    expect(refusal(open, add(took({ evidence: some })))).toMatch(/at most 8/);
    const many = run(rt, Array.from({ length: 20 }, (_, i) => add(took({ answers: { ...took().answers, when: i } }))), {}, open);
    expect(refusal(many, add(took()))).toMatch(/at most 20 findings/);
    expect(refusal(many, add(took({ inReport: false })))).toBe(""); // a theory doesn't count
    const once = run(rt, [add(took())], {}, open);
    expect(refusal(once, add(took({ evidence: [] })))).toMatch(/already says that/);
  });

  it("works during an interview; filing ends it, like anything else the player does", () => {
    const talking = run(rt, [V(id("loc.bakery")), { type: "act", action: "campaign:act.interview", target: id("char.owner"), citations: [] } as never], {}, open);
    expect(refusal(talking, add(took()))).toBe("");
    expect(run(rt, [FILE], {}, talking).player.interviews[0]).toMatchObject({ endedBy: "player", endedAt: talking.player.clock });
  });
});

describe("filing the report", () => {
  it("early: the world runs to the time limit without the player, and then the ending is decided", () => {
    const s = run(rt, [add(took()), FILE], {}, open);
    expect(s.player).toMatchObject({ filedAt: open.player.clock, clock: 2880, ended: { at: 2880, by: "filed", outcome: id("outcome.time_up") }, pendingRequests: [] });
    expect(s.player.inbox).toEqual(open.player.inbox); // no tips, no results
  });

  it("locks the findings, and can't be done twice", () => {
    const s = run(rt, [add(took()), FILE], {}, open);
    for (const c of [add(took({ inReport: false })), { type: "finding_edit", id: "f1", finding: took() } as never, { type: "finding_delete", id: "f1" } as never, FILE]) expect(refusal(s, c)).not.toBe("");
    expect(refusal(s, { type: "notebook_add", entry: { kind: "note", text: "Still mine." } } as never)).toBe("");
  });

  it("after the clock ran out, or after something ended the case: findings can still be written", () => {
    const late = run(rt, [WAIT(3000)], {}, open);
    expect(late.player.ended).toMatchObject({ by: "clock" });
    const filed = run(rt, [add(took()), FILE], {}, late);
    expect(filed.player).toMatchObject({ filedAt: 2880, ended: { by: "clock", outcome: id("outcome.time_up") } });

    const sold = run(rt, readScript("case-000-loud"));
    expect(sold.player.ended).toMatchObject({ by: "event", outcome: id("outcome.van_sold") });
    const after = run(rt, [add(took({ evidence: [] })), FILE], {}, sold);
    expect(after.player.ended).toEqual(sold.player.ended); // a fail state stands
    expect(after.player.filedAt).toBe(sold.player.clock);
  });

  it("is deterministic and survives a save", () => {
    const script = [add(took()), FILE];
    const s = run(rt, script, {}, open);
    expect(gameHash(run(rt, script, {}, open))).toBe(gameHash(s));
    const half = run(rt, script.slice(0, 1), {}, open);
    const back = fromSave(rt, JSON.parse(JSON.stringify(toSave(rt, half))));
    expect(gameHash(run(rt, script.slice(1), {}, back))).toBe(gameHash(s));
  });
});

describe("what a case writes", () => {
  const errorsOf = (change: (raw: RawCaseFiles) => void) => {
    const raw = toyRaw();
    change(raw);
    return loadErrors(raw).map((e) => `${e.file}: ${e.path}: ${e.message}`).join("\n");
  };
  const facts = (raw: RawCaseFiles) => fileData(raw, "truth/facts.json").facts as { id: string; claims?: object[]; absences?: object[]; truth: boolean }[];
  const fact = (raw: RawCaseFiles, name: string) => facts(raw).find((f) => f.id === id(`fact.${name}`))!;
  const outcomes = (raw: RawCaseFiles) => fileData(raw, "manifest.json").outcomes;

  it("claims fill every blank of a shared sentence with the right kind of thing", () => {
    const claim = (c: object) => errorsOf((raw) => (fact(raw, "van_at_river_lot").claims = [c]));
    expect(claim({ sentence: "nope", answers: {} })).toMatch(/Unknown sentence "nope"/);
    expect(claim({ sentence: "kept_at", answers: { what: [VAN] } })).toMatch(/needs an answer for "where"/);
    expect(claim({ sentence: "kept_at", answers: { what: [VAN], where: [EMPLOYEE] } })).toMatch(/can't fill "where"/);
    expect(claim({ sentence: "kept_at", answers: { what: [VAN], where: [id("loc.nowhere")] } })).toMatch(/nowhere/);
    expect(claim({ sentence: "went_missing", answers: { who: [EMPLOYEE], how: ["by_bus"] } })).toMatch(/"by_bus" is not one of the choices/);
    expect(claim({ sentence: "was_at", answers: { who: [EMPLOYEE], where: [id("loc.bakery")], when: ["late"] } })).toMatch(/"when" is a time/);
  });

  it("only true facts can be claimed, each thing by one fact", () => {
    expect(errorsOf((raw) => (fact(raw, "employee_home_all_night").claims = [{ sentence: "no_part", answers: { who: [EMPLOYEE] } }]))).toMatch(/A false fact can't be shown/);
    expect(errorsOf((raw) => (fact(raw, "neighbor_saw_van").claims = [{ sentence: "kept_at", answers: { what: [VAN], where: [id("loc.river_lot")] } }]))).toMatch(/already claims this/);
  });

  it("absences are checks that can be made", () => {
    const absence = (a: object) => errorsOf((raw) => (fact(raw, "neighbor_not_involved").absences = [a]));
    expect(absence({ action: "campaign:act.check_tickets" })).toMatch(/give the target/);
    expect(absence({ action: "campaign:act.dowsing", target: EMPLOYEE })).toMatch(/dowsing/);
    expect(absence({ action: "campaign:act.check_tickets", target: EMPLOYEE, of: { subtype: "postcard" } })).toMatch(/makes no "postcard" records/);
  });

  it("offenses are shared, and a terminal ending can't ask about the report", () => {
    expect(errorsOf((raw) => (fileData(raw, "world/characters.json").characters[1].charges[0].charge = "Joyriding"))).toMatch(/not an offense anyone can be accused of/);
    expect(errorsOf((raw) => (outcomes(raw)[0].trigger = { established: id("fact.van_at_river_lot") }))).toMatch(/closes the case before there is a report/);
    expect(errorsOf((raw) => Object.assign(outcomes(raw)[0], { terminal: false, trigger: { established: id("fact.employee_home_all_night") } }))).toMatch(/false/);
    expect(errorsOf((raw) => (fileData(raw, "behaviors/rules.json").rules[0].trigger = { established: id("fact.van_at_river_lot") }))).toMatch(/report/);
    expect(errorsOf((raw) => delete outcomes(raw)[0].text)).toMatch(/text/);
  });

  it("world rules without an assessment section leave no report to file", () => {
    const rules = rulesCopy();
    delete (rules as { assessment?: unknown }).assessment;
    const raw = toyRaw();
    expect(loadErrors(raw, rules).map((e) => e.message).join()).toMatch(/no assessment section/);
    for (const f of facts(raw)) Object.assign(f, { claims: [], absences: [] });
    fileData(raw, "text/debrief.json").hints = [];
    expect(() => loadRaw(raw, rules)).not.toThrow();
  });
});

describe("the debrief safety check (case:check)", () => {
  const findings = (change: (raw: RawCaseFiles) => void) => {
    const raw = toyRaw();
    change(raw);
    return validateBaked(bakeRaw(raw)).filter((f) => f.check === "debrief").map((f) => `${f.severity}: ${f.file}: ${f.path}: ${f.message}`);
  };
  const hint = (raw: RawCaseFiles) => fileData(raw, "text/debrief.json").hints[0];

  it("passes the toy case", () => {
    expect(findings(() => {})).toEqual([]);
  });

  it("catches a name, a plate or a place the player may not know, in hints, endings and questions", () => {
    expect(findings((raw) => (hint(raw).text = "Toy Neighbor saw it."))[0]).toMatch(/error: text\/debrief\.json: hints\[0\]\.text: .*"Neighbor"/);
    expect(findings((raw) => (hint(raw).text = "The neighbor, Neighbor by name."))[0]).toMatch(/char\.neighbor/);
    expect(findings((raw) => (hint(raw).text = "Toy Owner knows more."))).toEqual([]); // known from the start
    expect(findings((raw) => (fileData(raw, "manifest.json").outcomes[0].text = "Toy Neighbor was right."))[0]).toMatch(/outcomes\[0\]\.text/);
    expect(findings((raw) => (fileData(raw, "manifest.json").report.questions = ["What did Toy Neighbor see?"]))[0]).toMatch(/report\.questions\[0\]/);
  });

  it("allows a name its own condition takes the player to know", () => {
    const N = id("char.neighbor");
    const named = (when: object) => findings((raw) => Object.assign(hint(raw), { text: "Toy Neighbor had more to say.", when }));
    expect(named({ knowsEntity: N })).toEqual([]);
    expect(named({ all: [{ timeAfter: 0 }, { actionTaken: { id: "campaign:act.interview", target: N } }] })).toEqual([]);
    expect(named({ any: [{ timeAfter: 0 }, { knowsEntity: N }] })).toHaveLength(1);
    expect(named({ not: { knowsEntity: N } })).toHaveLength(1);
  });

  it("a critical fact nobody can state is an error, and so is asking about one", () => {
    const without = (raw: RawCaseFiles) => delete fileData(raw, "truth/facts.json").facts.find((f: { id: string }) => f.id === id("fact.van_at_river_lot")).claims;
    expect(findings(without)[0]).toMatch(/No finding can state this critical fact/);
    expect(findings((raw) => Object.assign(hint(raw), { when: { established: id("fact.owner_behind_on_rent") } }))[0]).toMatch(/hints\[0\]\.when: No finding can state/);
  });
});
