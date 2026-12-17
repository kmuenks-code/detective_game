import { describe, expect, it } from "vitest";
import { checkCase } from "../compiler/check-case";
import { validateRun } from "../compiler/validate/run";
import type { Command } from "../engine/runtime/commands";
import { gameHash, makeRuntime, step, type GameState } from "../engine/runtime/game";
import { readCaseDir } from "../compiler/read-case";
import { bakeRaw, readScript, run, WORLD_RULES_PATH, requests } from "./helpers";

/** case-002: a second toy case (hit-and-run at a rural crossing), built only from existing mechanisms. */

const DIR = "cases/case-002";
const NS = "case-002";
const READER = `${NS}:src.cr7_plate_reader`;

function runtime(seed?: string) {
  const { raw, errors } = readCaseDir(DIR);
  if (!raw || errors.length) throw new Error(JSON.stringify(errors));
  return makeRuntime(bakeRaw(raw, seed === undefined ? {} : { seed }));
}
const ACT = (action: string, extra: Partial<Extract<Command, { type: "act" }>> = {}): Command => ({ type: "act", action: `campaign:act.${action}` as never, citations: [], ...extra }) as Command;
const items = (s: GameState, seq: number) => {
  const fromInbox = requests(s).find((i) => i.seq === seq)?.evidence ?? [];
  return fromInbox.map((id) => s.player.evidence[id]!.item);
};

describe("case-002 (toy hit-and-run)", () => {
  it("checks clean: no errors, no warnings, other seeds too", () => {
    const report = checkCase(DIR, WORLD_RULES_PATH, { seeds: 2 });
    expect(report.ok, report.text).toBe(true);
    expect(report.warnings).toEqual([]);
  });

  const rt = runtime();
  const solved = run(rt, readScript("case-002-solve"));

  it("the solve script reaches the good outcome, which rests on the report, with a valid log", () => {
    expect(solved.player.ended).toMatchObject({ outcome: `${NS}:outcome.driver_identified`, by: "filed" });
    expect(validateRun(rt.baked, solved).filter((f) => f.severity === "error")).toEqual([]);
  });

  it("the clerk is off by a quarter of an hour; the driver lies until shown the plate read (interviews, data only)", () => {
    const clerk = run(rt, [ACT("interview", { target: `${NS}:char.clerk` as never })]).player.interviews[0]!.exchanges[0]!;
    expect(clerk.answer[1]).toMatch(/dark green pickup at the pumps around 21:30/); // seen at 21:20
    const driver = solved.player.interviews[1]!;
    expect(driver.exchanges.map((x) => x.answer[0])).toEqual(["What's this about?", "I was home all evening.", "All right, I was out in my truck. I left around 21:00 to get gas."]);
    expect(driver.endedAt).toBe(225);
  });

  it("the driver's phone was at the crossing: a plate read is grounds for its past locations (data only)", () => {
    const before = run(rt, readScript("case-002-solve").slice(0, 10));
    const phone = `${NS}:phone.driver`;
    const read = Object.values(before.player.evidence).map((e) => e.item).find((v) => v.subtype === "read" && v.data["plate"] === "KTR-4471")!;
    const wait: Command = { type: "wait", until: "inbox" };
    const s = run(rt, [
      ACT("numbers_of", { target: `${NS}:char.driver` as never }),
      ACT("request_phone_locations", { target: phone as never, window: { from: -700, to: -500 } as never, authorization: "subpoena", citations: [read.id] }),
      wait,
      wait,
    ], {}, before);
    const stays = Object.values(s.player.evidence).map((e) => e.item).filter((v) => v.subtype === "stay");
    expect(stays.map((v) => String(v.data["area"]).replace(`${NS}:src.tower_`, ""))).toEqual(["farms", "route7", "crossing", "farms"]);
    expect(validateRun(rt.baked, s)).toEqual([]);
  });

  it("keeps a timeline over its records with no case-specific code (workspace, after the case ends)", () => {
    const record = items(solved, 2).find((v) => v.subtype === "vehicle")!;
    const r = step(rt, solved, { type: "timeline_add", entry: { lane: "confirmed", from: record.eventTime!, text: "A pickup at the gas station", place: record.locations[0], evidence: [record.id] } } as never);
    if (!r.ok) throw new Error(r.errors.join("; "));
    expect(r.state.player.timeline).toMatchObject([{ id: "t1", lane: "confirmed", evidence: [record.id] }]);
  });

  it("keeps a board, a notebook and marks over its records with no case-specific code", () => {
    const record = items(solved, 2).find((v) => v.subtype === "vehicle")!;
    const s = run(
      rt,
      [
        { type: "board_add", ref: { kind: "entity", entity: `${NS}:char.driver` } },
        { type: "board_add", ref: { kind: "record", evidence: record.id } },
        { type: "board_connect", edge: { from: "b1", to: "b2", label: "his truck?", basis: "theory", evidence: [record.id] } },
        { type: "notebook_add", entry: { kind: "question", text: "Did he stop?", answer: "Yes", entities: [`${NS}:char.driver`], evidence: [record.id] } },
        { type: "mark_record", evidence: record.id, marks: { flagged: true, tags: ["pickup"] } },
      ] as never,
      {},
      solved,
    );
    expect(s.player.board.edges).toHaveLength(1);
    expect(s.player.notebook).toHaveLength(1);
    expect(s.player.evidence[record.id]!.flagged).toBe(true);
    expect(validateRun(rt.baked, s)).toEqual(validateRun(rt.baked, solved));
  });

  it("is deterministic: same seed and commands, same hash; another seed, other traffic", () => {
    expect(gameHash(run(runtime(), readScript("case-002-solve")))).toBe(gameHash(solved));
    expect(runtime("other").baked.bake.hash).not.toBe(rt.baked.bake.hash);
  });

  it("the gas station camera sees the pickup with a partial plate and the driver as a description", () => {
    const footage = items(solved, 2);
    const pickup = footage.filter((v) => v.subtype === "vehicle" && v.data["color"] === "dark green" && v.data["bodyType"] === "pickup");
    // Arriving, parking and the clerk's sighting are one stretch of footage: one record.
    expect(pickup).toHaveLength(1);
    expect(pickup[0]!.data["until"]).not.toBeNull();
    for (const v of pickup) {
      expect(v.data["plateRead"]).toBe("partial");
      expect(v.data["plate"]).toMatch(/^[K?][T?][R?]-[4?][4?][7?][1?]$/);
      expect(v.data["make"]).toBeNull(); // quality 0.7 is below the make threshold
    }
    const driver = footage.find((v) => v.subtype === "person" && v.data["height"] === "tall");
    expect(driver).toMatchObject({ characters: [], data: { build: "heavy", name: null } });
  });

  it("the crossing camera (low quality) sees the pickup but no plate", () => {
    const s = run(rt, [ACT("visit", { target: `${NS}:loc.crossing` as never }), ACT("request_footage", { target: `${NS}:src.crossing_camera` as never, window: { from: -625, to: -615 } }), { type: "wait", until: "inbox" }]);
    const seen = items(s, 1).filter((v) => v.subtype === "vehicle");
    expect(seen.find((v) => v.eventTime === -620)).toMatchObject({ data: { color: "dark green", bodyType: "pickup", plate: null, plateRead: "none" } });
    // The cyclist is seen; the driver, inside the cab, is not.
    expect(items(s, 1).filter((v) => v.subtype === "person" && v.eventTime === -620)).toHaveLength(1);
  });

  it("a plate search across every reader finds the pickup and reveals the reader", () => {
    const s = run(rt, [ACT("search_plate_reads", { window: { from: -700, to: -600 }, query: { plate: "KTR-4471" } }), { type: "wait", until: "inbox" }]);
    const reads = items(s, 0);
    expect(reads).toEqual([expect.objectContaining({ subtype: "read", source: READER, eventTime: -628, data: { plate: "KTR-4471", state: "MN", direction: "south" } })]);
    expect(s.player.knownEntities).toContain(READER);
  });

  it("a registration lookup that's too broad returns nothing but a note, and still costs the time", () => {
    const r = step(rt, run(rt, []), ACT("registration_lookup", { query: { plate: "*4*4*" } }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.result).toMatchObject({ evidence: [], notes: [{ code: "too_many_matches", limit: 25 }] });
    expect(r.state.player.clock).toBe(10);
    // A pattern with fewer than two known characters is refused before any time is spent.
    const vague = step(rt, run(rt, []), ACT("registration_lookup", { query: { plate: "*-*" } }));
    expect(vague.ok).toBe(false);
    if (!vague.ok) expect(vague.errors.join()).toMatch(/at least two known characters/);
  });
});
