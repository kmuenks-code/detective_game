import { describe, expect, it } from "vitest";
import type { RawCaseFiles } from "../engine/load/case-package";
import type { Command } from "../engine/runtime/commands";
import { assessmentOf, debriefOf, step, type GameState, type Runtime } from "../engine/runtime/game";
import { citedSupport } from "../engine/runtime/legal";
import { Sim } from "../engine/runtime/sim";
import { by, fileData, formatErrors, getConsent, I, loadErrors, readScript, run, toyRaw, toyRuntime, V } from "./helpers";

/** Grading a filed report, its endings and the debrief (milestone 10), on the toy case. */

const id = (s: string) => `case-000:${s}`;
const VAN = id("veh.van");
const EMPLOYEE = id("char.employee");
const OWNER = id("char.owner");
const NEIGHBOR = id("char.neighbor");
const INBOX: Command = { type: "wait", until: "inbox" };
const FILE: Command = { type: "file_report" };
const act = (action: string, extra: object): Command => ({ type: "act", action: `campaign:act.${action}`, citations: [], ...extra }) as never;
const footage = (from: number, to: number) => act("request_footage", { target: id("src.main_st_camera"), window: { from, to } });

const rt = toyRuntime();
/** The street camera's footage and the neighbor's word in hand. */
const held = run(rt, [V(id("loc.main_street")), footage(-480, -360), INBOX]);
const items = (s: GameState) => Object.values(s.player.evidence).map((e) => e.item);
/** The owner names the neighbor, who can then be talked to. */
const MEET: Command[] = [V(id("loc.bakery")), I(OWNER), { type: "interview_end" }, I(NEIGHBOR), { type: "interview_end" }];
const SEEN = items(held).find((v) => v.data["plate"] === "TOY-001")!.id as string;
const OTHER = items(held).find((v) => v.data["plate"] !== "TOY-001" && v.subtype === "vehicle")!.id as string;

const add = (sentence: string, answers: object, evidence: readonly string[] = [], extra: object = {}): Command => ({ type: "finding_add", finding: { sentence, answers, evidence, inReport: true, ...extra } }) as never;
const took = (evidence: readonly string[], answers: object = {}, extra: object = {}) => add("took", { who: [EMPLOYEE], what: [VAN], from: [id("loc.bakery")], when: -415, ...answers }, evidence, extra);
const keptAt = (evidence: readonly string[], where = id("loc.river_lot")) => add("kept_at", { what: [VAN], where: [where] }, evidence);

const file = (findings: readonly Command[], from = held, runtime: Runtime = rt) => run(runtime, [...findings, FILE], {}, from);
const grade = (findings: readonly Command[], from = held, runtime: Runtime = rt) => assessmentOf(runtime, file(findings, from, runtime))!;
const reasons = (findings: readonly Command[], from = held, runtime: Runtime = rt) => grade(findings, from, runtime).findings.map((f) => f.reason ?? f.grade);

describe("one finding", () => {
  it("is supported if it is right and a cited record shows it", () => {
    const a = grade([took([SEEN])]);
    expect(a.findings).toMatchObject([{ id: "f1", grade: "supported" }]);
    expect(a.established).toEqual([id("fact.employee_took_van")]);
  });

  it("is unsupported for one hidden reason or another", () => {
    expect(reasons([took([SEEN], { who: [OWNER] })])).toEqual(["wrong"]);
    expect(reasons([took([])])).toEqual(["uncited"]);
    expect(reasons([took([OTHER])])).toEqual(["unrelated"]);
  });

  it("names everyone right or is wrong", () => {
    expect(reasons([took([SEEN], { who: [EMPLOYEE, OWNER] })])).toEqual(["wrong"]);
  });

  it("takes a time within the tolerance", () => {
    // The fact says D0 00:05 (-415); the shared rules allow 2 hours.
    expect(reasons([took([SEEN], { when: -415 + 120 })])).toEqual(["supported"]);
    expect(reasons([took([SEEN], { when: -415 - 121 })])).toEqual(["wrong"]);
  });

  it("theories aren't graded", () => {
    expect(grade([took([SEEN], {}, { inReport: false })])).toMatchObject({ findings: [], overall: "nothing", established: [] });
  });

  it("clearing somebody the case says nothing about is neither right nor wrong", () => {
    const a = grade([took([SEEN]), add("no_part", { who: [OWNER] }, [OTHER])]);
    expect(a.findings[1]).toMatchObject({ grade: "unsupported", reason: "untracked" });
    expect(a.overall).not.toBe("not_borne_out");
    expect(reasons([add("no_part", { who: [EMPLOYEE] }, [SEEN])])).toEqual(["wrong"]); // they did it
  });
});

describe("accusations", () => {
  const accuse = (evidence: readonly string[], who = EMPLOYEE, offense = "Vehicle theft") => add("accused", { who: [who], offense }, evidence);
  const solved = run(rt, readScript("case-000-interviews"));
  const word = items(solved).find((v) => v.category === "interviews" && v.data["speaker"] === EMPLOYEE && /took the v/.test(String(v.data["statement"])))!.id as string;
  const film = items(solved).find((v) => v.data["plate"] === "TOY-001")!.id as string;

  it("need two records, not all of them somebody's word", () => {
    expect(reasons([accuse([SEEN])])).toEqual(["too_few"]);
    expect(reasons([accuse([film, word])], solved)).toEqual(["supported"]);
    expect(grade([accuse([film, word])], solved).established).toEqual([id("fact.employee_took_van")]);
  });

  it("on statements alone, aren't enough", () => {
    // The employee says it twice over: in what they say, and in a second admission.
    const twice = { ...solved, player: { ...solved.player, evidence: { ...solved.player.evidence, [id("ev.copy")]: { ...solved.player.evidence[word as never]!, item: { ...solved.player.evidence[word as never]!.item, id: id("ev.copy") } } } }, world: { ...solved.world, evidenceProvenance: { ...solved.world.evidenceProvenance, [id("ev.copy")]: { ...solved.world.evidenceProvenance[word as never]!, evidenceId: id("ev.copy"), derivedFrom: [id("evt.alarm_off_at_night")] } } } } as GameState;
    expect(reasons([accuse([word, id("ev.copy")])], twice)).toEqual(["testimony_only"]);
  });

  it("two things somebody says about one event both count, as one record", () => {
    const raw = toyRaw();
    fileData(raw, "world/characters.json").characters.find((c: { id: string }) => c.id === EMPLOYEE).charges[0].facts.push(id("fact.van_at_river_lot"));
    const game = toyRuntime(raw);
    const also = id("ev.also");
    const { player, world } = solved;
    const both = {
      ...solved,
      player: { ...player, evidence: { ...player.evidence, [also]: { ...player.evidence[word as never]!, item: { ...player.evidence[word as never]!.item, id: also } } } },
      world: { ...world, evidenceProvenance: { ...world.evidenceProvenance, [also]: { ...world.evidenceProvenance[word as never]!, evidenceId: also, supports: [id("fact.van_at_river_lot")] } } },
    } as GameState;
    expect(reasons([accuse([film, word])], both, game)).not.toEqual(["supported"]);
    expect(reasons([accuse([film, word, also])], both, game)).toEqual(["supported"]);
    expect(reasons([accuse([film, also, word])], both, game)).toEqual(["supported"]);
    expect(reasons([accuse([word, also])], both, game)).not.toEqual(["supported"]);
  });

  it("the same footage asked for twice is one record", () => {
    const again = run(rt, [footage(-420, -400), INBOX], {}, held);
    const films = items(again).filter((v) => v.data["plate"] === "TOY-001").map((v) => v.id as string);
    expect(films.length).toBeGreaterThan(0);
    expect(reasons([accuse(films)], again)).toEqual(["too_few"]);
  });

  it("name the person and the offense they are charged with", () => {
    expect(reasons([accuse([film, word], OWNER)], solved)).toEqual(["wrong"]);
    expect(reasons([accuse([film, word], EMPLOYEE, "Burglary")], solved)).toEqual(["wrong"]);
  });
});

describe("records that only point to a fact", () => {
  const TOOK = id("fact.employee_took_van");
  /** The street camera, a bank record and an order each point to who took the van. Neither of the last two has that fact. */
  const pointing = (pointers: object[], extra: (raw: RawCaseFiles) => void = () => undefined, who = OWNER) => {
    const raw = toyRaw();
    fileData(raw, "truth/facts.json").facts.find((f: { id: string }) => f.id === TOOK).pointers = pointers;
    extra(raw);
    const game = toyRuntime(raw);
    return { game, s: run(game, [...readScript("case-000-interviews").slice(0, -1), V(id("loc.bakery")), ...getConsent(who, id("src.bakery_books")), act("request_business_records", { target: id("src.bakery_books"), window: { from: -1440, to: -300 }, ...by(who) }), INBOX]) };
  };
  const CAMERA = { category: "cctv", establishesFact: TOOK };
  const ORDER = { category: "business_records", derivedFromEvent: id("evt.phone_order") };
  const WORD = { category: "interviews", establishesFact: TOOK };
  const pick = (s: GameState, category: string, when: (v: ReturnType<typeof items>[number]) => boolean = () => true) => items(s).filter((v) => v.category === category && when(v)).map((v) => v.id as string);
  const film = (s: GameState) => pick(s, "cctv", (v) => v.data["plate"] === "TOY-001")[0]!;
  const order = (s: GameState) => pick(s, "business_records", (v) => s.world.evidenceProvenance[v.id]!.derivedFrom.includes(id("evt.phone_order") as never))[0]!;
  const word = (s: GameState) => pick(s, "interviews", (v) => /took the v/.test(String(v.data["statement"])))[0]!;
  const accuse = (evidence: readonly string[]) => add("accused", { who: [EMPLOYEE], offense: "Vehicle theft" }, evidence);

  it("one doesn't prove it, however much its event establishes", () => {
    const { game, s } = pointing([CAMERA]);
    expect(reasons([took([film(s)])], s, game)).toEqual(["only_points"]);
    expect(grade([took([film(s)])], s, game).established).toEqual([]);
    expect(debriefOf(game, file([took([film(s)])], s, game))!.report!.hints.join()).toMatch(/only point to it/);
  });

  it("two kinds do together, and one of them may be a record of something else", () => {
    const { game, s } = pointing([CAMERA, ORDER]);
    expect(reasons([took([order(s)])], s, game)).toEqual(["only_points"]);
    expect(reasons([took([film(s), order(s)])], s, game)).toEqual(["supported"]);
    expect(reasons([took([film(s), order(s)])], s, pointing([CAMERA]).game)).toEqual(["only_points"]);
  });

  it("two of one kind don't", () => {
    const passes = { category: "cctv" };
    const { game, s } = pointing([passes]);
    const two = pick(s, "cctv").slice(0, 2);
    expect(two).toHaveLength(2);
    expect(reasons([took(two)], s, game)).toEqual(["only_points"]);
  });

  it("an accusation takes three kinds, or one record that shows it", () => {
    const three = pointing([CAMERA, ORDER, WORD]);
    expect(reasons([accuse([film(three.s), order(three.s)])], three.s, three.game)).toEqual(["only_points"]);
    expect(reasons([accuse([film(three.s), order(three.s), word(three.s)])], three.s, three.game)).toEqual(["supported"]);
    const { game, s } = pointing([CAMERA]);
    expect(reasons([accuse([film(s), word(s)])], s, game)).toEqual(["supported"]);
  });

  it("one obtained improperly doesn't count", () => {
    // The employee hands over books that aren't theirs to give.
    const { game, s } = pointing([CAMERA, ORDER], undefined, EMPLOYEE);
    expect(reasons([took([film(s), order(s)])], s, game)).toEqual(["improper"]);
  });

  it("a check can be a pointer too", () => {
    const { game, s } = pointing([CAMERA], (raw) => {
      fileData(raw, "truth/facts.json").facts.find((f: { id: string }) => f.id === TOOK).absences = [{ action: "campaign:act.check_tickets", target: EMPLOYEE, pointsOnly: true }];
    });
    const asked = run(game, [act("check_tickets", { target: EMPLOYEE })], {}, s);
    const checks = [asked.player.log.at(-1)!.seq];
    expect(reasons([took([], {}, { checks })], asked, game)).toEqual(["only_points"]);
    expect(reasons([took([film(s)], {}, { checks })], asked, game)).toEqual(["supported"]);
  });

  it("a court takes one like any other record", () => {
    const { game, s } = pointing([CAMERA]);
    expect(citedSupport(new Sim(game.baked, s, game.resolvers), [film(s) as never])[0]!.supports).toContain(TOOK);
  });

  it("only a true fact has them, and they name what exists", () => {
    const errorsOf = (what: string, pointers: object[]) => {
      const raw = toyRaw();
      fileData(raw, "truth/facts.json").facts.find((f: { id: string }) => f.id === id(what)).pointers = pointers;
      return formatErrors(loadErrors(raw));
    };
    expect(errorsOf("fact.employee_took_van", [CAMERA, ORDER])).toBe("");
    expect(errorsOf("fact.employee_home_all_night", [{ category: "cctv" }])).toMatch(/false fact/i);
    expect(errorsOf("fact.employee_took_van", [{ derivedFromEvent: id("evt.nothing") }])).toMatch(/pointers\[0\].*evt\.nothing/);
    expect(errorsOf("fact.employee_took_van", [{ category: "nonsense" }])).toMatch(/nonsense/);
  });
});

describe("what was obtained improperly", () => {
  const BOOKS = id("src.bakery_books");
  /** The bakery's order book shows the van's whereabouts here, so who hands it over decides what it is worth. */
  const shady = () => {
    const raw = toyRaw();
    fileData(raw, "truth/events.json").events.find((e: { id: string }) => e.id === id("evt.phone_order")).facts = [id("fact.van_at_river_lot")];
    return toyRuntime(raw);
  };
  const order = (game: Runtime, who: string) => run(game, [V(id("loc.bakery")), ...getConsent(who, BOOKS), act("request_business_records", { target: BOOKS, window: { from: -1440, to: -300 }, ...by(who) }), INBOX]);
  const shows = (s: GameState) => items(s).find((v) => v.subtype === "order" && s.world.evidenceProvenance[v.id]!.derivedFrom.includes(id("evt.phone_order") as never))!.id as string;

  it("supports nothing, and only the hint says so", () => {
    const game = shady();
    const proper = order(game, OWNER);
    expect(reasons([keptAt([shows(proper)])], proper, game)).toEqual(["supported"]);
    const improper = order(game, EMPLOYEE);
    expect(reasons([keptAt([shows(improper)])], improper, game)).toEqual(["improper"]);
    const d = debriefOf(game, file([keptAt([shows(improper)])], improper, game))!;
    expect(d.report!.hints.join()).toMatch(/without the authority/);
    expect(debriefOf(game, file([keptAt([shows(proper)])], proper, game))!.report!.hints.join()).not.toMatch(/without the authority/);
  });
});

describe("checks that found nothing", () => {
  const tickets = (who: string) => act("check_tickets", { target: who });
  const known = run(rt, MEET, {}, held);
  const clears = (checks: number[], evidence: string[] = []) => add("no_part", { who: [NEIGHBOR] }, evidence, { checks });

  it("show a fact by what they didn't find", () => {
    const s = run(rt, [tickets(NEIGHBOR)], {}, known);
    const seq = s.player.log.at(-1)!.seq;
    expect(reasons([clears([seq])], s)).toEqual(["supported"]);
    expect(reasons([clears([1])], s)).toEqual(["unrelated"]); // the footage
  });

  it("show nothing about somebody else, or while the answer is out", () => {
    const s = run(rt, [tickets(OWNER)], {}, known);
    expect(reasons([clears([s.player.log.at(-1)!.seq])], s)).toEqual(["unrelated"]);
    const waiting = run(rt, [footage(-300, -200)], {}, known);
    const r = step(rt, waiting, clears([waiting.player.log.at(-1)!.seq]));
    expect(!r.ok && r.errors.join()).toMatch(/isn't a check that came back/);
  });

  /** The same, shown by the street camera having no car by at a certain time. */
  const quiet = (absence: object) => {
    const raw = toyRaw();
    fileData(raw, "truth/facts.json").facts.find((f: { id: string }) => f.id === id("fact.neighbor_not_involved")).absences = [{ action: "campaign:act.request_footage", target: id("src.main_st_camera"), ...absence }];
    const game = toyRuntime(raw);
    const s = run(game, [V(id("loc.main_street")), footage(-480, -360), INBOX, ...MEET]);
    return reasons([clears([1])], s, game);
  };
  it("have to cover the time, and only what is looked for there counts as found", () => {
    const at = items(held).find((v) => v.id === SEEN)!.eventTime!;
    expect(quiet({})).toEqual(["unrelated"]); // the footage isn't empty
    expect(quiet({ during: { from: at, to: at } })).toEqual(["unrelated"]);
    expect(quiet({ during: { from: at, to: at }, of: { subtype: "vehicle", data: { color: ["plaid"] } } })).toEqual(["supported"]);
    expect(quiet({ during: { from: -600, to: -360 }, of: { subtype: "vehicle", data: { color: ["plaid"] } } })).toEqual(["unrelated"]); // not all of it was asked for
  });
});

describe("the whole report", () => {
  const solved = run(rt, readScript("case-000-interviews"));
  const film = items(solved).find((v) => v.data["plate"] === "TOY-001")!.id as string;

  it("counts the important matters it doesn't touch, whatever it says about the others", () => {
    expect(grade([]).missing).toBe(2);
    const missing = (c: Command) => grade([c]).missing;
    // Right and proven, right and unproven, or wrong: the count can't tell them apart.
    expect([took([SEEN]), took([]), took([OTHER]), took([SEEN], { who: [OWNER] }), took([], { when: 100 })].map(missing)).toEqual([1, 1, 1, 1, 1]);
    expect([keptAt([SEEN]), keptAt([], id("loc.impound_lot"))].map(missing)).toEqual([1, 1]);
    expect(grade([took([]), keptAt([])]).missing).toBe(0);
  });

  it("gets one line on the whole", () => {
    const overall = (c: readonly Command[], from = held) => grade(c, from).overall;
    expect(overall([])).toBe("nothing");
    expect(overall([took([SEEN], { who: [OWNER] })])).toBe("not_borne_out");
    expect(overall([took([SEEN]), keptAt([], id("loc.impound_lot"))])).toBe("partly");
    expect(overall([took([SEEN])])).toBe("partly"); // the rest is missing
    expect(overall([took([SEEN]), keptAt([])])).toBe("unproven");
    expect(overall([took([]), keptAt([OTHER])])).toBe("luck");
  });

  it("well supported takes proof of everything important", () => {
    const raw: RawCaseFiles = toyRaw();
    fileData(raw, "truth/events.json").events.find((e: { id: string }) => e.id === id("evt.van_pass_main_st")).facts.push(id("fact.van_at_river_lot"));
    const game = toyRuntime(raw);
    const s = run(game, [V(id("loc.main_street")), footage(-480, -360), INBOX]);
    const a = grade([took([SEEN]), keptAt([SEEN])], s, game);
    expect(a).toMatchObject({ overall: "well_supported", missing: 0 });
    expect(a.established).toEqual([id("fact.employee_took_van"), id("fact.van_at_river_lot")]);
  });

  it("can decide the ending, filed early or after the clock ran out", () => {
    const raw = toyRaw();
    const outcomes = fileData(raw, "manifest.json").outcomes;
    outcomes.push({ id: id("outcome.proved"), label: "Proved", text: "You proved it.", priority: 15, terminal: false, trigger: { established: id("fact.employee_took_van") } });
    outcomes.push({ id: id("outcome.slip"), label: "Slip", text: "You named the wrong person.", priority: 14, terminal: false, trigger: { reported: { grade: "unsupported", reason: "wrong" } } });
    const game = toyRuntime(raw);
    const s = run(game, [V(id("loc.main_street")), footage(-480, -360), INBOX]);
    const ending = (c: Command, from: GameState) => file([c], from, game).player.ended;
    expect(ending(took([SEEN]), s)).toMatchObject({ outcome: id("outcome.proved"), by: "filed" });
    expect(ending(took([SEEN], { who: [OWNER] }), s)).toMatchObject({ outcome: id("outcome.slip") });
    const late = run(game, [{ type: "wait", minutes: 3000 }], {}, s);
    expect(debriefOf(game, late)).toEqual({ by: "clock", at: 2880 }); // nothing yet: the report can still decide it
    expect(ending(took([SEEN]), late)).toMatchObject({ outcome: id("outcome.proved"), by: "clock" });
    expect(debriefOf(game, file([took([SEEN])], late, game))!.ending).toBe("You proved it.");
  });

  it("an ending something brought about is told at once, and the report comes after", () => {
    expect(debriefOf(rt, held)).toBeUndefined();
    expect(debriefOf(rt, solved)).toEqual({ by: "event", at: solved.player.clock, ending: "The van is back at the bakery before the weekend orders." });
    const d = debriefOf(rt, file([took([film])], solved))!;
    expect(d.report).toMatchObject({ filedAt: solved.player.clock, findings: [{ id: "f1", grade: "supported" }], missing: 1 });
  });
});

describe("hints", () => {
  const hintsOf = (s: GameState, game: Runtime = rt) => debriefOf(game, s)!.report!.hints;
  const NEIGHBOR_HINT = /Someone who lives close by/;

  it("a case's hint shows only if its condition holds", () => {
    expect(hintsOf(file([])).join()).toMatch(NEIGHBOR_HINT);
    expect(hintsOf(file([], run(rt, MEET, {}, held))).join()).not.toMatch(NEIGHBOR_HINT);
  });

  it("shared hints look at how the records were asked for and cited", () => {
    expect(hintsOf(file([took([OTHER])])).join()).toMatch(/Not every finding is shown/);
    expect(hintsOf(file([took([SEEN])])).join()).not.toMatch(/Not every finding is shown/);
    const raw = toyRaw();
    fileData(raw, "text/debrief.json").hints = [{ text: "Overwritten.", when: { requestNote: { code: "overwritten", action: "campaign:act.request_footage" } }, priority: 1 }];
    const game = toyRuntime(raw);
    const early = run(game, [V(id("loc.main_street")), footage(-100000, -360), INBOX]);
    expect(hintsOf(file([], early, game), game)).toContain("Overwritten.");
    expect(hintsOf(file([], run(game, [V(id("loc.main_street")), footage(-480, -360), INBOX]), game), game)).not.toContain("Overwritten.");
  });

  it("at most six are shown, the most pressing first", () => {
    const raw = toyRaw();
    fileData(raw, "text/debrief.json").hints = Array.from({ length: 9 }, (_, i) => ({ text: `Hint ${i}.`, when: { timeAfter: 0 }, priority: 100 + i }));
    const game = toyRuntime(raw);
    expect(hintsOf(file([], run(game, []), game), game)).toEqual([8, 7, 6, 5, 4, 3].map((i) => `Hint ${i}.`));
  });
});
