import { describe, expect, it } from "vitest";
import { validateRun } from "../compiler/validate/run";
import { buildCase, type RawCaseFiles } from "../engine/load/case-package";
import { fromSave, gameHash, interviewQuestions, startGame, step, toSave, type GameState, type Runtime } from "../engine/runtime/game";
import type { Command } from "../engine/runtime/commands";
import { fileData, I, loadStandardActions, loadWorldRules, readScript, run, toyRaw, toyRuntime, V, WAIT } from "./helpers";

const NS = "case-000";
const id = (s: string) => `${NS}:${s}`;
const OWNER = id("char.owner");
const EMPLOYEE = id("char.employee");
const NEIGHBOR = id("char.neighbor");
const VAN = id("veh.van");
const TEXT = "text/interviews.json";
const CHARS = "world/characters.json";

const lines = loadWorldRules().interviews!.lines;
const pool = (p: keyof typeof lines) => [...lines[p].calm, ...(lines[p].nervous ?? [])];

const ASK = (topic: string, over: { subject?: string; window?: { from: number; to: number }; press?: boolean } = {}): Command =>
  ({ type: "interview_ask", topic: topic.includes(":") ? topic : `campaign:topic.${topic}`, press: false, ...over }) as Command;
const SHOW = (evidence: string): Command => ({ type: "interview_present", evidence }) as Command;
const END: Command = { type: "interview_end" };
const NIGHT = { from: -480, to: -240 };

const RENT = ASK("about", { subject: id("org.bakery") });
const RENT_PRESSED = ASK("about", { subject: id("org.bakery"), press: true });
const DIRECTION = ASK(id("topic.van_direction"));
const NOTHING = ASK("left_anything", { subject: OWNER });

const last = (s: GameState) => s.player.interviews.at(-1)!;
const answer = (s: GameState) => last(s).exchanges.at(-1)!;
const stance = (s: GameState, who: string) => s.world.interviews[who as never]!.stance;
const firedTimes = (s: GameState, rule: string) => s.world.firedRules.filter((r) => r.id === id(rule)).map((r) => r.at);
const hidden = (s: GameState, ev: string) => s.world.evidenceProvenance[ev as never]!;
const item = (s: GameState, ev: string) => s.player.evidence[ev as never]!.item;

/** The employee's interview profile, changed. */
function withProfile(who: number, interview: object): RawCaseFiles {
  const raw = toyRaw();
  fileData(raw, CHARS).characters[who].interview = interview;
  return raw;
}

/** Up to the Main Street footage in hand and the employee across the table, having just lied. */
const confrontation = readScript("case-000-interviews").slice(0, 12);

describe("what people tell", () => {
  const rt = toyRuntime();

  it("volunteers at the start, with a time as they remember it", () => {
    const s = run(rt, [I(OWNER), I(NEIGHBOR)]);
    const x = answer(s);
    expect(x.kind).toBe("opening");
    expect(x.answer[1]).toBe("I saw the bakery's van go by on Main Street, around 00:30."); // seen 00:12, remembered 20 minutes late
    const v = item(s, x.evidence[0]!);
    expect(v).toMatchObject({ category: "interviews", subtype: "statement", source: NEIGHBOR, eventTime: -390, characters: [], locations: [id("loc.main_street")] });
    expect(v.data).toMatchObject({ speaker: NEIGHBOR, question: null, mentions: [VAN, id("loc.main_street")] });
  });

  it("naming someone lets the player know of them", () => {
    expect(startGame(rt).player.knownEntities).not.toContain(NEIGHBOR);
    expect(run(rt, [I(OWNER)]).player.knownEntities).toContain(NEIGHBOR);
  });

  it("if_asked: told when asked, unless they are guarded; then only when pressed", () => {
    const told = run(rt, [I(OWNER), I(NEIGHBOR), DIRECTION]);
    expect(answer(told).answer).toEqual(["It went east, toward the river."]);

    const raw = toyRaw();
    fileData(raw, CHARS).characters[2].interview = { stance: { cooperation: 1 } };
    delete fileData(raw, "knowledge/neighbor.json").knowledge[0].entries[1].disclosure.unlockedBy;
    const guarded = toyRuntime(raw);
    const s = run(guarded, [I(OWNER), I(NEIGHBOR), DIRECTION]);
    expect(last(s).exchanges[0]!.evidence).toEqual([]); // nothing volunteered
    expect(pool("evasive")).toContain(answer(s).answer[0]);
    const pressed = run(guarded, [ASK(id("topic.van_direction"), { press: true })], {}, s);
    expect(last(pressed).exchanges[2]!.answer).toEqual(["It went east, toward the river."]);
  });

  it("if_pressed: a dodge when asked, the fact when pressed or when they trust the player", () => {
    const asked = run(rt, [I(OWNER), RENT]);
    expect(pool("evasive")).toContain(answer(asked).answer[0]);
    expect(answer(asked).evidence).toEqual([]);
    expect(answer(run(rt, [RENT_PRESSED], {}, asked)).answer[0]).toMatch(/two months behind/);
    expect(answer(run(toyRuntime(withProfile(0, { stance: { trust: 3 } })), [I(OWNER), RENT])).answer[0]).toMatch(/two months behind/);
  });

  it("if_confronted: lies until shown the record that breaks the lie; holding it is not enough", () => {
    const lied = run(rt, confrontation);
    const id1 = answer(lied).evidence[0]!;
    expect(item(lied, id1).data["statement"]).toMatch(/home all night/);
    // The footage is already in hand, and they still say the same.
    const again = run(rt, [ASK("about", { subject: VAN })], {}, lied);
    expect(pool("repeat")).toContain(answer(again).answer[0]);
    expect(answer(again).answer[1]).toMatch(/home all night/);

    const wrong = run(rt, [SHOW(id("ev.r3_2"))], {}, lied);
    expect(pool("unmoved")).toContain(answer(wrong).answer[0]);

    const broken = run(rt, [SHOW(id("ev.r3_1"))], {}, lied);
    expect(answer(broken).answer[0]).toMatch(/I took the van\. It was around 00:00/);
    expect(stance(broken, EMPLOYEE).nervousness).toBe(stance(lied, EMPLOYEE).nervousness + 1);
    // From then on that is their answer.
    expect(answer(run(rt, [ASK("whereabouts", { window: NIGHT })], {}, broken)).answer[1]).toMatch(/I took the van/);
  });

  it("never: sounds exactly like not knowing", () => {
    const secret = run(rt, [I(EMPLOYEE), ASK("about", { subject: id("loc.river_lot") })]);
    const nothing = run(rt, [I(EMPLOYEE), NOTHING]);
    expect(answer(secret).answer).toEqual(answer(nothing).answer);
    expect(pool("unknown")).toContain(answer(secret).answer[0]);
    expect(stance(secret, EMPLOYEE)).toEqual(stance(nothing, EMPLOYEE));
  });

  it("a question can have its own lines for nobody having an answer, a secret included", () => {
    const { nothing } = rt.baked.topics.find((t) => t.id === "campaign:topic.whereabouts")!;
    const s = run(rt, [I(OWNER), ASK("whereabouts", { window: NIGHT })]);
    expect(nothing).toContain(answer(s).answer[0]);
    expect(answer(s).evidence).toEqual([]);
    // It goes before their own way of not knowing too.
    const raw = toyRaw();
    fileData(raw, TEXT).interviews[0].unknown = ["Ask me about bread."];
    const own = toyRuntime(raw);
    expect(nothing).toContain(answer(run(own, [I(OWNER), ASK("whereabouts", { window: NIGHT })])).answer[0]);
    expect(answer(run(own, [I(OWNER), NOTHING])).answer[0]).toBe("Ask me about bread.");
  });

  it("what only confronting opens, and nothing does, is dodged for good, and needs no text", () => {
    const raw = toyRaw();
    fileData(raw, CHARS).characters[0].knowledge.push({ factId: id("fact.employee_took_van"), belief: "true", disclosure: { default: "if_confronted" } });
    const call = { id: id("evt.owner_told"), offset: 0, type: "call", actors: [OWNER, id("phone.owner"), id("phone.neighbor")], tags: ["background"], facts: [id("fact.employee_took_van")] };
    fileData(raw, "behaviors/schedule.json").schedule[0].effects[0].events.push(call);
    const built = buildCase(raw, loadWorldRules(), undefined, loadStandardActions());
    expect(built.ok && built.case.warnings.filter((w) => /no interview text/.test(w.message))).toEqual([]);
    const dodge = run(toyRuntime(raw), [WAIT(1500), I(OWNER), ASK("about", { subject: VAN })]);
    expect(pool("evasive")).toContain(answer(dodge).answer[0]);
  });

  it("wording can follow the person's stance", () => {
    const nervous = toyRuntime(withProfile(1, { stance: { nervousness: 3 } }));
    expect(answer(run(nervous, [...confrontation, SHOW(id("ev.r3_1"))])).answer[0]).toMatch(/^Oh no\./);
  });

  it("nobody tells what they haven't learned yet", () => {
    const raw = toyRaw();
    const call = { id: id("evt.owner_told_of_tow"), offset: 30, type: "call", actors: [OWNER, id("phone.owner"), id("phone.neighbor")], tags: ["background"], facts: [id("fact.van_at_river_lot")] };
    fileData(raw, "behaviors/schedule.json").schedule[0].effects[0].events.push(call);
    fileData(raw, CHARS).characters[0].knowledge.push({ factId: id("fact.van_at_river_lot"), belief: "true", disclosure: { default: "if_asked" } });
    fileData(raw, TEXT).interviews[0].statements.push({ factId: id("fact.van_at_river_lot"), text: "They towed it from the river." });
    const rt2 = toyRuntime(raw);
    const q = ASK("about", { subject: VAN });
    expect(pool("unknown")).toContain(answer(run(rt2, [I(OWNER), q])).answer[0]);
    expect(answer(run(rt2, [WAIT(1500), I(OWNER), q])).answer[0]).toBe("They towed it from the river.");
  });

  it("a fact without text is never told, nor hinted at by an id", () => {
    const raw = toyRaw();
    fileData(raw, TEXT).interviews.splice(1, 1);
    const s = run(toyRuntime(raw), [I(OWNER), END]);
    const silent = run(toyRuntime(raw), [ASK("about", { subject: VAN })], {}, run(toyRuntime(raw), [I(EMPLOYEE), END, I(EMPLOYEE)], {}, s));
    expect(JSON.stringify(silent.player)).not.toContain(":fact.");
  });
});

describe("statements as evidence", () => {
  const rt = toyRuntime();

  it("support only the fact told, not everything the event behind it established", () => {
    const s = run(rt, [I(OWNER), I(NEIGHBOR)]);
    const h = hidden(s, answer(s).evidence[0]!);
    expect(h.derivedFrom).toEqual([id("evt.gen.interview.1"), id("evt.neighbor_sees_van")]);
    expect(h.supports).toEqual([id("fact.neighbor_saw_van")]);
  });

  it("a lie supports nothing and derives only from the conversation", () => {
    const s = run(rt, confrontation);
    const h = hidden(s, answer(s).evidence[0]!);
    expect(h).toMatchObject({ derivedFrom: [id("evt.gen.interview.4")], supports: [], relevance: "misleading" });
  });

  it("a lie, a mistake and the truth look alike to the player", () => {
    const s = run(rt, [...confrontation, SHOW(id("ev.r3_1"))]);
    const all = Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.category === "interviews");
    expect(all.length).toBeGreaterThanOrEqual(5);
    expect(new Set(all.map((v) => v.reliability)).size).toBe(1);
    expect(new Set(all.map((v) => Object.keys(v.data).sort().join())).size).toBe(1);
    expect(new Set(all.map((v) => v.legalBasis)).size).toBe(1);
  });

  it("a confession counts as evidence of the fact", () => {
    const solved = run(rt, [...confrontation, SHOW(id("ev.r3_1")), V(id("loc.river_lot"))]);
    expect(solved.player.ended?.outcome).toBe(id("outcome.van_recovered"));
  });

  it("pass provenance, during the interview and after", () => {
    const mid = run(rt, [...confrontation, SHOW(id("ev.r3_1"))]);
    expect(validateRun(rt.baked, mid).filter((f) => f.severity === "error")).toEqual([]);
    expect(validateRun(rt.baked, run(rt, [END], {}, mid)).filter((f) => f.severity === "error")).toEqual([]);
  });
});

describe("stance", () => {
  const rt = toyRuntime();

  it("asking calmly builds trust; pressing wears cooperation down", () => {
    expect(stance(run(rt, [I(OWNER), RENT, END]), OWNER)).toEqual({ cooperation: 3, nervousness: 1, trust: 2 });
    expect(stance(run(rt, [I(OWNER), RENT_PRESSED, END]), OWNER)).toEqual({ cooperation: 2, nervousness: 2, trust: 0 });
    expect(stance(run(rt, [I(OWNER), END]), OWNER).trust).toBe(1); // no question, no trust
  });

  it("asking the same thing again for nothing costs cooperation", () => {
    const s = run(rt, [I(OWNER), NOTHING, NOTHING]);
    expect(stance(s, OWNER).cooperation).toBe(2);
  });

  it("out of patience, they end it; the next time they will talk again, a little", () => {
    const s = run(rt, [I(OWNER), RENT_PRESSED, ASK("about", { subject: VAN, press: true }), ASK("about", { subject: EMPLOYEE, press: true })]);
    expect(last(s)).toMatchObject({ endedBy: "character", endedAt: s.player.clock });
    expect(pool("done")).toContain(answer(s).answer[0]);
    expect(step(rt, s, RENT)).toMatchObject({ ok: false, errors: ["You aren't interviewing anyone"] });
    expect(stance(run(rt, [I(OWNER)], {}, s), OWNER).cooperation).toBe(1);
  });
});

describe("the questions on offer", () => {
  const rt = toyRuntime();

  it("are the same whoever is asked", () => {
    const base = run(rt, [I(OWNER), END]);
    const offers = [OWNER, EMPLOYEE, NEIGHBOR].map((who) => interviewQuestions(rt, run(rt, [I(who)], {}, base)));
    expect(offers[1]).toEqual(offers[0]);
    expect(offers[2]).toEqual(offers[0]);
    expect(offers[0]!.find((q) => q.topic === "campaign:topic.about")!.subjects).toContain(NEIGHBOR);
  });

  it("can wait for something to have happened", () => {
    const raw = toyRaw();
    fileData(raw, "knowledge/neighbor.json").topics[0].availableWhen = [{ visited: id("loc.main_street") }];
    const rt2 = toyRuntime(raw);
    const has = (s: GameState) => interviewQuestions(rt2, s).some((q) => q.topic === id("topic.van_direction"));
    expect(has(startGame(rt2))).toBe(false);
    expect(has(run(rt2, [V(id("loc.main_street"))]))).toBe(true);
    expect(step(rt2, run(rt2, [I(OWNER)]), DIRECTION).ok).toBe(false);
  });

  it("reject what the player can't ask", () => {
    const s = run(rt, [I(EMPLOYEE)]);
    const why = (c: Command) => {
      const r = step(rt, s, c);
      expect(r.state).toBe(s);
      return r.ok ? "" : r.errors.join("; ");
    };
    expect(why(ASK("about", { subject: NEIGHBOR }))).toMatch(/don't know of/);
    expect(why(ASK("about"))).toMatch(/needs someone or something/);
    expect(why(ASK("last_contact", { subject: VAN }))).toMatch(/can't be asked about/);
    expect(why(ASK("whereabouts"))).toMatch(/needs a time window/);
    expect(why(ASK("whereabouts", { window: { from: 0, to: 9999 } }))).toMatch(/future/);
    expect(why(ASK("gossip"))).toMatch(/not a question/);
    expect(why(SHOW(id("ev.r9_9")))).toMatch(/don't hold/);
    expect(step(rt, startGame(rt), RENT).ok).toBe(false);
  });
});

describe("the clock and the world", () => {
  const rt = toyRuntime();

  it("costs a base time plus time per question or record shown", () => {
    expect(run(rt, [I(OWNER), RENT, RENT_PRESSED, END]).player.clock).toBe(15 + 5 + 5);
  });

  it("is logged, and reacted to, when it ends; doing anything else ends it", () => {
    const open = run(rt, [I(EMPLOYEE), RENT]);
    expect(open.player.log).toEqual([]);
    expect(firedTimes(open, "rule.employee_alarmed_by_interview")).toEqual([]);
    const s = run(rt, [WAIT(1)], {}, open);
    expect(s.player.log).toMatchObject([{ seq: 0, target: EMPLOYEE, startedAt: 0, at: 20, result: "ok" }]);
    expect(last(s)).toMatchObject({ seq: 0, endedBy: "player", endedAt: 20 });
    expect(firedTimes(s, "rule.employee_alarmed_by_interview")).toEqual([20]);
    // A rejected action leaves the interview going.
    expect(step(rt, open, V(NEIGHBOR)).state).toBe(open);
    // Workspace commands don't interrupt.
    expect(last(run(rt, [{ type: "set_note", entity: OWNER, text: "x" } as Command], {}, open)).endedAt).toBeUndefined();
  });

  // Alarmed by an interview ending at 15, the employee drives the van home from 75 to 100.
  it("someone who is elsewhere can't be reached, and nothing reacts to the attempt", () => {
    const s = run(rt, [I(EMPLOYEE), WAIT(50)]);
    const r = step(rt, s, I(EMPLOYEE));
    expect(r).toMatchObject({ ok: true, result: { code: "unreachable", evidence: [] } });
    expect(r.state.player.clock).toBe(65 + 10);
    expect(r.state.player.interviews).toHaveLength(1);
    expect(firedTimes(r.state, "rule.employee_calls_owner")).toEqual([15]);
    expect(step(rt, run(rt, [WAIT(60)], {}, r.state), I(EMPLOYEE))).toMatchObject({ result: { code: "ok" } });
  });

  it("someone who has to be elsewhere leaves in the middle", () => {
    const s = run(rt, [I(EMPLOYEE), WAIT(40), I(EMPLOYEE), NOTHING]);
    expect(s.player.clock).toBe(75);
    const left = run(rt, [NOTHING], {}, s);
    expect(last(left)).toMatchObject({ endedBy: "left", endedAt: 75 });
    expect(lines.left.calm).toContain(answer(left).answer[0]);
  });

  it("a person can refuse, or be out of reach altogether; a refusal counts as having tried them", () => {
    const refuses = step(toyRuntime(withProfile(1, { refuses: true })), startGame(rt), I(EMPLOYEE));
    expect(refuses).toMatchObject({ result: { code: "refused" } });
    expect(firedTimes(refuses.state, "rule.employee_alarmed_by_interview")).toEqual([10]);
    const raw = withProfile(1, { unreachable: [{ not: { visited: id("loc.bakery") } }] });
    expect(step(toyRuntime(raw), startGame(rt), I(EMPLOYEE))).toMatchObject({ result: { code: "unreachable" } });
    expect(last(run(toyRuntime(raw), [V(id("loc.bakery")), I(EMPLOYEE)])).exchanges).toHaveLength(1);
  });

  it("the case can end in the middle of one, and the log stays whole", () => {
    const s = run(rt, [WAIT(2860), I(OWNER), RENT]);
    expect(s.player.ended?.at).toBe(2880);
    expect(last(s)).toMatchObject({ endedAt: 2880 });
    expect(last(s).endedBy).toBeUndefined();
    expect(s.player.log.at(-1)).toMatchObject({ seq: last(s).seq, target: OWNER });
  });
});

describe("saves and determinism", () => {
  const rt = toyRuntime();
  const all = [...confrontation, SHOW(id("ev.r3_1")), RENT, END];

  it("the same commands give the same hash, saved and resumed anywhere, mid-interview included", () => {
    const whole = gameHash(run(rt, all));
    const resume = (r: Runtime, s: GameState) => fromSave(r, JSON.parse(JSON.stringify(toSave(r, s))));
    for (let n = 1; n < all.length; n++) {
      expect(gameHash(run(rt, all.slice(n), {}, resume(rt, run(rt, all.slice(0, n))))), `resumed after ${n}`).toBe(whole);
    }
  });

  it("a save made with other interview text is refused", () => {
    const raw = toyRaw();
    fileData(raw, TEXT).interviews[0].opening = "Yes?";
    expect(() => fromSave(toyRuntime(raw), toSave(rt, startGame(rt)))).toThrow(/data has changed/);
  });
});

describe("load checks", () => {
  const errorsOf = (mutate: (raw: RawCaseFiles) => void) => {
    const raw = toyRaw();
    mutate(raw);
    const r = buildCase(raw, loadWorldRules(), undefined, loadStandardActions());
    return r.ok ? r.case.warnings.map((w) => `warning: ${w.message}`) : r.errors.map((e) => `${e.file}: ${e.path}: ${e.message}`);
  };
  const statement = (raw: RawCaseFiles, who: number, n: number) => fileData(raw, TEXT).interviews[who].statements[n];

  it("the toy case is clean", () => {
    expect(errorsOf(() => {})).toEqual([]);
  });

  it.each<[string, (raw: RawCaseFiles) => void, RegExp]>([
    ["a token that means nothing", (r) => (statement(r, 0, 0).text = "At {noon}."), /text\/interviews\.json: interviews\[0\]\.statements\[0\]\.text: "\{noon\}" means nothing/],
    ["an unknown entity", (r) => (statement(r, 0, 0).text = "{case-000:char.ghost} did it."), /Unknown entity/],
    ["a name without its token", (r) => (statement(r, 0, 0).text = "Ask the Neighbor."), /"Neighbor" is a character's name/],
    ["a time in a lie, which has none", (r) => (statement(r, 2, 0).text = "Home at {time}."), /only statements of facts they believe/],
    ["text for what they don't know", (r) => (statement(r, 0, 0).factId = id("fact.van_at_river_lot")), /has no knowledge of/],
    ["two texts for one person", (r) => fileData(r, TEXT).interviews.push({ character: OWNER }), /already has interview text/],
    ["a question nobody defined", (r) => (fileData(r, "knowledge/neighbor.json").topics = []), /Unknown id "case-000:topic\.van_direction"|topic\.van_direction/],
    ["a subject the question can't take", (r) => (fileData(r, "knowledge/employee.json").knowledge[0].entries[0].disclosure.topics[1].topic = "campaign:topic.last_contact"), /can't be asked about a vehicle/],
    ["a window the question doesn't ask", (r) => (fileData(r, "knowledge/employee.json").knowledge[0].entries[0].disclosure.topics[0].topic = "campaign:topic.about"), /asks about no time window/],
    ["an interview action that takes a window", (r) => (r.files = [...r.files, { path: "actions/x.json", data: { actions: [{ id: id("act.chat"), label: "Chat", subsystem: "interviews", timeCost: 5, target: { kinds: ["character"] }, params: { window: true }, resolve: "interview" }] } }]), /can't have params\.window/],
  ])("rejects %s", (_, mutate, message) => {
    expect(errorsOf(mutate).join("\n")).toMatch(message);
  });

  it("warns about facts no question reaches and people without text", () => {
    expect(errorsOf((r) => delete fileData(r, "truth/facts.json").facts[5].about).join()).toMatch(/warning: No question reaches what case-000:char\.owner knows/);
    expect(errorsOf((r) => void fileData(r, TEXT).interviews.splice(0, 1)).join()).toMatch(/warning: case-000:char\.owner has no interview text yet/);
  });
});
