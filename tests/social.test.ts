import { describe, expect, it } from "vitest";
import { validateCase } from "../compiler/validate";
import { validateRun } from "../compiler/validate/run";
import { accountOwner, platformOf } from "../engine/bake/socials";
import { storyLog } from "../engine/subsystems/phone";
import { SocialLife } from "../engine/generators/social-life";
import type { Command } from "../engine/runtime/commands";
import type { GameState } from "../engine/runtime/game";
import { Sim } from "../engine/runtime/sim";
import { bakeRaw, fileData, I, loadErrors, requests, run, toyRaw, toyRuntime, WAIT } from "./helpers";

/** Social media (milestone 8e). */

const id = (s: string) => `case-000:${s}`;
const [EMPLOYEE, NEIGHBOR, OWNER] = [id("social.employee"), id("social.neighbor"), id("social.owner")];
const ACT = (action: string, extra: object = {}): Command => ({ type: "act", action: `campaign:act.${action}`, citations: [], ...extra }) as never;
const LAST_MONTH = { from: -43200, to: 0 };
const INBOX: Command = { type: "wait", until: "inbox" };
const rows = (s: GameState, subtype: string) => Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.subtype === subtype);
const WHEELS = "Got wheels for the weekend. Don't ask.";

const rt = toyRuntime();
const knowing = (...ids: string[]): GameState => {
  const s = run(rt, []);
  return { ...s, player: { ...s.player, knownEntities: [...s.player.knownEntities, ...ids] as never } };
};
const errorsIn = (s: GameState) => validateRun(rt.baked, s).filter((f) => f.severity === "error");
const view = (account: string) => ACT("view_posts", { target: account, window: LAST_MONTH });

describe("accounts", () => {
  it("everyone alike has them: a share of the town on each platform, once, with a handle of its own", () => {
    const accounts = [...rt.baked.entities.values()].filter((e) => e.kind === "social_account");
    const people = [...rt.baked.entities.values()].filter((e) => e.kind === "character");
    const on = (p: string) => accounts.filter((a) => platformOf(a) === id(p));
    expect(on("src.chatter").length / people.length).toBeGreaterThan(0.5);
    expect(on("src.chatter").length / people.length).toBeLessThan(0.7);
    for (const p of ["src.chatter", "src.snapbook"]) {
      expect(new Set(on(p).map((a) => a.attrs["handle"])).size).toBe(on(p).length);
      expect(new Set(on(p).map(accountOwner)).size).toBe(on(p).length);
    }
  });

  it("are found by the name shown or the handle, which proves nothing about whose they are", () => {
    const s = run(rt, [ACT("find_accounts", { query: { name: "rolls*" } })]);
    const [profile] = rows(s, "profile");
    expect(profile!.data).toMatchObject({ account: EMPLOYEE, handle: "@rolls_and_wheels", shownName: "T. Employee", privacy: "public" });
    expect(profile!.data["connections"]).toContainEqual(expect.stringContaining("(Toy Neighbor)"));
    expect(profile!.characters).toEqual([]);
    expect(s.player.knownEntities).toContain(EMPLOYEE);
    expect(s.player.knownEntities).not.toContain(NEIGHBOR); // a name in a list is only text
    expect(validateRun(rt.baked, s)).toEqual([]);
  });

  it("too many matches list none; a platform narrows it down", () => {
    const name = rt.baked.generatedEntities.find((e) => e.kind === "character")!;
    const last = String((name as { name?: string }).name).split(" ").at(-1)!;
    const wide = run(rt, [ACT("find_accounts", { query: { name: `*${last.slice(0, 2)}*` } })]);
    expect(rows(wide, "profile")).toEqual([]);
    const s = run(rt, [ACT("find_accounts", { query: { name: "toy owner", platform: "Chatter" } })], {}, knowing(id("src.chatter")));
    expect(rows(s, "profile").map((v) => v.data["account"])).toEqual([OWNER]);
  });
});

describe("posts", () => {
  it("a private account shows its profile and no posts", () => {
    const s = run(rt, [view(OWNER)], {}, knowing(OWNER));
    expect(rows(s, "post")).toEqual([]);
  });

  it("a deleted post is gone, and whoever shared it still shows the wording", () => {
    const before = run(rt, [view(EMPLOYEE)], {}, knowing(EMPLOYEE, NEIGHBOR));
    expect(rows(before, "post").at(-1)!.data).toMatchObject({ text: WHEELS, state: "public", deletedAt: null });
    const after = run(rt, [I(id("char.employee")), WAIT(50), ACT("view_posts", { target: EMPLOYEE, window: { from: -301, to: -299 } }), ACT("search_posts", { window: LAST_MONTH, query: { words: "wheels" } })], {}, knowing(EMPLOYEE, NEIGHBOR));
    const found = rows(after, "post");
    expect(found.map((v) => v.data["account"])).toEqual([NEIGHBOR]);
    expect(found[0]!.data).toMatchObject({ sharedFrom: "@rolls_and_wheels (T. Employee)", sharedText: WHEELS });
    expect(errorsIn(after)).toEqual([]);
  });

  it("the platform has everything: who holds the account, and the deleted post", () => {
    const start = { ...knowing(EMPLOYEE), player: { ...knowing(EMPLOYEE).player, consents: [{ from: id("char.employee"), source: EMPLOYEE, at: 0 }] as never } };
    const s = run(rt, [I(id("char.employee")), { type: "interview_end" }, WAIT(50), ACT("request_account_records", { target: EMPLOYEE, window: { from: -400, to: 0 }, authorization: "consent", consentFrom: id("char.employee") }), INBOX], {}, start);
    expect(rows(s, "holder").map((v) => v.data["holder"])).toEqual([id("char.employee")]);
    const post = rows(s, "post").find((v) => v.data["text"] === WHEELS)!;
    expect(post.data).toMatchObject({ state: "deleted", deletedAt: 60 });
    expect(errorsIn(s)).toEqual([]);
  });

  it("without consent it takes a warrant", () => {
    const offer = ACT("request_account_records", { target: EMPLOYEE, window: LAST_MONTH });
    expect(() => run(rt, [offer], {}, knowing(EMPLOYEE))).toThrow(/needs a legal basis \(consent, warrant\)/);
    const s = run(rt, [{ ...offer, authorization: "warrant" } as never, INBOX], {}, knowing(EMPLOYEE));
    expect(requests(s)[0]!.notes).toMatchObject([{ code: "denied", reason: "insufficient" }]);
  });

  it("ordinary posts don't depend on what was looked at first", () => {
    const account = rt.baked.generatedEntities.find((e) => e.kind === "social_account" && e.attrs["privacy"] === "public" && accountOwner(e)?.includes(":char.gen."))!.id;
    const story = storyLog(new Sim(rt.baked, run(rt, []), rt.resolvers).resolverWorld());
    const life = SocialLife.of(rt.baked);
    const whole = life.posts(account, -43200, 0, story);
    expect([...life.posts(account, -43200, -20001, story), ...life.posts(account, -20000, 0, story)]).toEqual(whole);
    expect(SocialLife.of(bakeRaw()).posts(account, -43200, 0, story)).toEqual(whole);
  });

  it("after T0 the case's people post only what the story says", () => {
    const story = storyLog(new Sim(rt.baked, run(rt, []), rt.resolvers).resolverWorld());
    const theirs = [...rt.baked.entities.values()].filter((e) => e.kind === "social_account" && [id("char.owner"), id("char.employee"), id("char.neighbor")].includes(accountOwner(e)!));
    for (const a of theirs) expect(SocialLife.of(rt.baked).posts(a.id, 0, 2880, story)).toEqual([]);
  });
});

describe("checks on posts", () => {
  const ONLINE = "truth/online.json";
  const problems = (change: (events: Record<string, unknown>[]) => void) => {
    const raw = toyRaw();
    change(fileData(raw, ONLINE).events);
    return validateCase(bakeRaw(raw)).filter((f) => f.check === "social").map((f) => `${f.severity} ${f.path}: ${f.message}`);
  };

  it("what is shared was posted before, on the same platform, and only its account deletes it", () => {
    expect(problems(() => {})).toEqual([]);
    expect(problems((e) => (e[1]!["t"] = -310))).toEqual([expect.stringMatching(/^error events\[1\]\.payload\.repost_of: .*isn't posted until/)]);
    const deleted = (who: string, t: number) => ({ id: id("evt.gone"), t, type: "posts_deleted", actors: [id(`char.${who}`), id(`social.${who}`)], payload: { posts: [id("evt.employee_posts")] }, tags: ["background"] });
    expect(problems((e) => void e.push(deleted("neighbor", -200)))).toEqual([expect.stringMatching(/can't delete it/)]);
    expect(problems((e) => void e.push(deleted("employee", -295)))).toEqual([expect.stringMatching(/was deleted at/)]);
  });

  it("a post tagged where its author wasn't is a warning", () => {
    expect(problems((e) => Object.assign(e[0]!, { t: -395, payload: { text: "Hello", place: id("loc.capital") } }))).toEqual([expect.stringMatching(/^warning events\[0\]\.payload\.place: Tagged at/)]);
  });

  it("a post says something, and an account is on a platform and somebody's", () => {
    const raw = toyRaw();
    fileData(raw, ONLINE).events[0].payload = {};
    fileData(raw, "world/online.json").entities[3].links = [];
    const text = loadErrors(raw).map((e) => e.message).join("\n");
    expect(text).toMatch(/A post needs `text`, a `photo` or a `repost_of`/);
    expect(text).toMatch(/A social account is on a platform/);
    expect(text).toMatch(/belongs to someone/);
  });
});
