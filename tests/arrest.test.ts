import { describe, expect, it } from "vitest";
import { checkCustody } from "../compiler/validate/custody";
import { validateRun } from "../compiler/validate/run";
import type { RawCaseFiles } from "../engine/load/case-package";
import type { Command } from "../engine/runtime/commands";
import type { EvidenceView } from "../engine/model/evidence";
import { availableActions, step, type GameState, type Runtime } from "../engine/runtime/game";
import { bakeRaw, expectNoErrors, fileData, I, loadErrors, requests, run, toyRaw, toyRuntime, WAIT } from "./helpers";

/** Arrests and what being in custody changes (milestone 8f), on the toy case. */

const id = (s: string) => `case-000:${s}`;
const EMPLOYEE = id("char.employee");
const OWNER = id("char.owner");
const VAN = id("veh.van");
const INBOX: Command = { type: "wait", until: "inbox" };
const act = (action: string, target: string, extra: object = {}): Command => ({ type: "act", action: `campaign:act.${action}`, target, citations: [], ...extra }) as never;
const arrest = (who: string, ...citations: string[]): Command => act("arrest", who, { authorization: "warrant", citations });
const POSTS: Command[] = [{ type: "act", action: "campaign:act.find_accounts", query: { name: "rolls*" }, citations: [] } as never, act("view_posts", id("social.employee"), { window: { from: -100000, to: 0 } })];
const item = (s: GameState, f: (v: EvidenceView) => boolean) => Object.values(s.player.evidence).map((e) => e.item).filter(f);

/** The toy case with a post that gives the employee away. */
function telling(change: (raw: RawCaseFiles) => void = () => {}): Runtime {
  const raw = toyRaw();
  fileData(raw, "truth/online.json").events.find((e: { id: string }) => e.id === id("evt.employee_posts")).facts = [id("fact.employee_took_van")];
  fileData(raw, "truth/online.json").events.push({ id: id("evt.employee_posts_again"), t: -200, type: "social_post", actors: [EMPLOYEE, id("social.employee")], payload: { text: "Long night." }, tags: ["background"] },
    { id: id("evt.employee_posts_more"), t: -190, type: "social_post", actors: [EMPLOYEE, id("social.employee")], payload: { text: "Coffee." }, tags: ["background"] });
  change(raw);
  return toyRuntime(raw);
}
const rt = telling();
const posts = run(rt, POSTS);
const mine = item(posts, (v) => v.subtype === "post");
const proof = mine.find((v) => String(v.data["text"]).includes("wheels"))!.id;
const other = mine.find((v) => v.id !== proof)!.id;
const inJail = run(rt, [arrest(EMPLOYEE, proof, other), INBOX, INBOX], {}, posts);

describe("the warrant", () => {
  it("takes two records about them, one of which shows something they did", () => {
    expect(requests(inJail).map((i) => i.notes[0]!.code)).toEqual(["granted", "arrested"]);
    expect(inJail.player.clock - posts.player.clock).toBe(15 + 180 + 60);
    expect(inJail.player.custody).toEqual([{ who: EMPLOYEE, at: inJail.player.clock }]);
    expect(item(inJail, (v) => v.category === "arrest")[0]!.data).toEqual({ person: EMPLOYEE, charges: "Vehicle theft" });
    expectNoErrors(validateRun(rt.baked, inJail));
  });

  it("is refused with one answer, whatever is missing, and changes nothing", () => {
    const third = mine.filter((v) => v.id !== proof && v.id !== other)[0]?.id ?? other;
    for (const cites of [[proof], [other, third], []]) {
      const s = run(rt, [arrest(EMPLOYEE, ...cites), INBOX], {}, posts);
      expect(requests(s).at(-1)!.notes).toEqual([{ code: "denied", by: "court", reason: "insufficient" }]);
      expect(s.player.custody).toEqual([]);
      expect(s.world.firedRules).toEqual(run(rt, [WAIT(195)], {}, posts).world.firedRules);
    }
  });

  it("doesn't rest on what was got improperly", () => {
    const tainted: GameState = { ...posts, world: { ...posts.world, evidenceProvenance: { ...posts.world.evidenceProvenance, [proof]: { ...posts.world.evidenceProvenance[proof]!, improper: "no_authority" } } } };
    const s = run(rt, [arrest(EMPLOYEE, proof, other), INBOX], {}, tainted);
    expect(requests(s).at(-1)!.notes).toEqual([{ code: "denied", by: "court", reason: "insufficient" }]);
  });

  it("of someone who did nothing is refused the same way", () => {
    const s = run(rt, [arrest(OWNER, proof, other), INBOX], {}, posts);
    expect(requests(s).at(-1)!.notes).toEqual([{ code: "denied", by: "court", reason: "insufficient" }]);
  });

  it("can't be served on someone nobody can find", () => {
    const gone = telling((raw) => (fileData(raw, "world/characters.json").characters[1].interview = { unreachable: true }));
    const s = run(gone, [arrest(EMPLOYEE, proof, other), INBOX, INBOX], {}, run(gone, POSTS));
    expect(requests(s).at(-1)!.notes).toEqual([{ code: "not_located" }]);
    expect(s.player.custody).toEqual([]);
  });

  it("shows nobody's charges to the player", () => {
    expect(JSON.stringify(availableActions(rt, posts))).not.toMatch(/Vehicle theft|charges/);
    expect(JSON.stringify(posts.player)).not.toMatch(/Vehicle theft/);
  });
});

describe("in custody", () => {
  it("they can be interviewed, and a second arrest makes no sense", () => {
    const r = step(rt, inJail, I(EMPLOYEE));
    expect(r.ok && r.result?.code).toBe("ok");
    const again = step(rt, inJail, arrest(EMPLOYEE, proof, other));
    expect(!again.ok && again.errors.join()).toMatch(/already under arrest/);
  });

  it("the jail has them, for whoever asks", () => {
    const s = run(rt, [act("check_institutions", EMPLOYEE)], {}, inJail);
    expect(item(s, (v) => v.category === "institutional")[0]!.data).toMatchObject({ person: EMPLOYEE, institution: "jail" });
  });

  it("nobody in custody answers the door", () => {
    const STREET = id("loc.main_street");
    const there = telling((raw) => (fileData(raw, "world/characters.json").characters[1].links.find((l: { rel: string }) => l.rel === "lives_at").to = STREET));
    const start = run(there, POSTS);
    const answered = (s: GameState) => run(there, [act("canvass", STREET)], {}, s).world.appendedEvents.filter((e) => e.type === "canvass").at(-1)!.actors.includes(EMPLOYEE as never);
    // In the evening, when they are home.
    expect(answered(run(there, [WAIT(255 + 480)], {}, start))).toBe(true);
    expect(answered(run(there, [arrest(EMPLOYEE, proof, other), INBOX, INBOX, WAIT(480)], {}, start))).toBe(false);
  });

  it("their own plans end: without the arrest the van is moved, with it the van stays", () => {
    const alarmed = run(rt, [I(EMPLOYEE), { type: "interview_end" }], {}, posts);
    expect(run(rt, [WAIT(200)], {}, alarmed).world.entityLocations[VAN as never]).toBe(id("loc.employee_home"));
    const s = run(rt, [I(EMPLOYEE), { type: "interview_end" }, WAIT(400)], {}, inJail);
    expect(s.world.entityLocations[VAN as never]).toBe(id("loc.river_lot"));
    expect(s.world.appendedEvents.filter((e) => e.t > inJail.player.clock && e.actors.includes(EMPLOYEE as never))).toEqual([]);
  });

  it("what was already on its way doesn't land", () => {
    // The rule fires on the interview; its effects would land after the arrest.
    const slow = telling((raw) => (fileData(raw, "behaviors/rules.json").rules.find((r: { id: string }) => r.id === id("rule.employee_moves_van")).delay = 600));
    const s = run(slow, [I(EMPLOYEE), { type: "interview_end" }, arrest(EMPLOYEE, proof, other), INBOX, INBOX], {}, run(slow, POSTS));
    expect(s.world.pendingEffects.map((p) => p.rule)).toContain(id("rule.employee_moves_van"));
    const after = run(slow, [WAIT(700)], {}, s);
    expect(after.world.entityLocations[VAN as never]).toBe(id("loc.river_lot"));
  });

  it("conditions see it, and `unless` calls off what others would have done", () => {
    const withFriend = telling((raw) => {
      fileData(raw, "behaviors/rules.json").rules.push(
        { id: id("rule.owner_posts_thanks"), owner: OWNER, trigger: { inCustody: EMPLOYEE }, effects: [{ type: "appendEvents", events: [{ id: id("evt.owner_thanks"), type: "social_post", actors: [OWNER, id("social.owner")], payload: { text: "Thank you." }, tags: ["background"] }] }] },
        { id: id("rule.owner_worries"), owner: OWNER, trigger: { timeAfter: 10 }, delay: 1000, unless: { inCustody: EMPLOYEE }, effects: [{ type: "appendEvents", events: [{ id: id("evt.owner_worries"), type: "social_post", actors: [OWNER, id("social.owner")], payload: { text: "Where is it?" }, tags: ["background"] }] }] },
      );
    });
    const start = run(withFriend, POSTS);
    const ids = (s: GameState) => s.world.appendedEvents.map((e) => e.id);
    const free = run(withFriend, [WAIT(1200)], {}, start);
    expect(ids(free)).toContain(id("evt.owner_worries"));
    const caught = run(withFriend, [arrest(EMPLOYEE, proof, other), INBOX, INBOX, WAIT(900)], {}, start);
    expect(ids(caught)).toContain(id("evt.owner_thanks"));
    expect(ids(caught)).not.toContain(id("evt.owner_worries"));
    expectNoErrors(validateRun(withFriend.baked, caught));
  });

  it("asking for leave isn't doing it: rules on the action wait", () => {
    const watching = telling((raw) => {
      fileData(raw, "manifest.json").knownAtStart.push(id("loc.employee_home"));
      fileData(raw, "behaviors/rules.json").rules.push({ id: id("rule.search_noticed"), trigger: { actionTaken: { id: "campaign:act.search_place", target: id("loc.employee_home") } }, effects: [{ type: "adjustCounter", counter: id("ctr.alert"), delta: 1 }] });
    });
    const s = run(watching, [act("search_place", id("loc.employee_home"), { authorization: "warrant", citations: [proof, other] }), INBOX], {}, run(watching, POSTS));
    expect(s.world.counters[id("ctr.alert") as never]).toBe(0);
    expect(run(watching, [act("search_place", id("loc.employee_home"), { authorization: "warrant" })], {}, s).world.counters[id("ctr.alert") as never]).toBe(1);
  });
});

describe("checks on case data", () => {
  it("charges are made up of true facts", () => {
    const raw = toyRaw();
    fileData(raw, "world/characters.json").characters[1].charges[0].facts = [id("fact.employee_home_all_night")];
    expect(loadErrors(raw).map((e) => e.message).join()).toMatch(/made up of true facts/);
  });

  it("warns when an arrest would stop only half of a rule", () => {
    expect(checkCustody(bakeRaw())).toEqual([]);
    const raw = toyRaw();
    const rule = {
      id: id("rule.both_post"),
      trigger: { timeAfter: 100 },
      effects: [{ type: "appendEvents", events: [EMPLOYEE, OWNER].map((who, i) => ({ id: id(`evt.both_post_${i}`), type: "social_post", actors: [who, id(who === OWNER ? "social.owner" : "social.employee")], payload: { text: "Hi." }, tags: ["background"] })) }],
    };
    fileData(raw, "behaviors/rules.json").rules.push(rule);
    expect(checkCustody(bakeRaw(raw)).map((f) => [f.severity, f.file])).toEqual([["warning", "behaviors/rules.json"]]);
    (rule as { unless?: object }).unless = { inCustody: EMPLOYEE };
    expect(checkCustody(bakeRaw(raw))).toEqual([]);
  });
});
