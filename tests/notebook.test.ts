import { describe, expect, it } from "vitest";
import { tidyTags } from "../engine/player/notebook";
import type { Command } from "../engine/runtime/commands";
import { gameHash, step, type GameState } from "../engine/runtime/game";
import { run, toyRuntime, V, WAIT } from "./helpers";
import { openToy } from "./session.helpers";

const NS = "case-000";
const VAN = `${NS}:veh.van`;
const MAIN_ST = `${NS}:loc.main_street`;
const FOOTAGE: Command[] = [
  V(MAIN_ST),
  { type: "act", action: "campaign:act.request_footage" as never, target: `${NS}:src.main_st_camera` as never, window: { from: -480, to: -360 }, citations: [] },
  { type: "wait", until: "inbox" },
];
const cmd = (c: Record<string, unknown>) => c as never as Command;
const write = (entry: Record<string, unknown>) => cmd({ type: "notebook_add", entry });
const mark = (evidence: string, marks: Record<string, unknown>) => cmd({ type: "mark_record", evidence, marks });

describe("notebook commands", () => {
  const rt = toyRuntime();
  const start = run(rt, FOOTAGE);
  const [a, b] = Object.keys(start.player.evidence) as [string, string];
  const errors = (s: GameState, c: Command) => {
    const r = step(rt, s, c);
    return r.ok ? [] : r.errors;
  };

  it("keeps questions and notes with the time they were written, and answers questions", () => {
    let s = run(rt, [write({ kind: "question", text: " Who had the keys? ", entities: [VAN, VAN], evidence: [a] }), write({ kind: "note", text: "Ask about the lock" })], {}, start);
    expect(s.player.notebook).toEqual([
      { id: "n1", at: start.player.clock, kind: "question", text: "Who had the keys?", entities: [VAN], evidence: [a] },
      { id: "n2", at: start.player.clock, kind: "note", text: "Ask about the lock", entities: [], evidence: [] },
    ]);
    s = run(rt, [WAIT(30), cmd({ type: "notebook_edit", id: "n1", entry: { kind: "question", text: "Who had the keys?", answer: "The employee" } })], {}, s);
    expect(s.player.notebook[0]).toMatchObject({ at: start.player.clock, answer: "The employee", evidence: [] });
    s = run(rt, [cmd({ type: "notebook_delete", id: "n1" })], {}, s);
    expect(s.player.notebook.map((e) => e.id)).toEqual(["n2"]);
  });

  it("refuses empty entries, answers to notes, and what the player doesn't know or hold", () => {
    expect(errors(start, write({ kind: "note", text: " " })).join()).toMatch(/Write something first/);
    expect(errors(start, write({ kind: "note", text: "x", answer: "y" })).join()).toMatch(/Only a question can have an answer/);
    expect(errors(start, write({ kind: "question", text: "x", entities: [`${NS}:char.neighbor`], evidence: [`${NS}:ev.nothing`] }))).toEqual([`You don't know "${NS}:char.neighbor"`, `You don't hold record "${NS}:ev.nothing"`]);
    expect(errors(start, cmd({ type: "notebook_edit", id: "n9", entry: { kind: "note", text: "x" } }))).toEqual(['No notebook entry "n9"']);
    expect(errors(start, cmd({ type: "notebook_delete", id: "n9" }))).toEqual(['No notebook entry "n9"']);
  });

  it("marks records with a flag, a note and tags, spelled one way", () => {
    const s = run(rt, [mark(a, { flagged: true, notes: "Look at this", tags: [" Side  street ", "side street"] }), mark(b, { tags: ["SIDE STREET", "later"] })], {}, start);
    expect(s.player.evidence[a as never]).toMatchObject({ flagged: true, notes: "Look at this", tags: ["Side street"] });
    expect(s.player.evidence[b as never]).toMatchObject({ flagged: false, notes: "", tags: ["Side street", "later"] });
    expect(s.player.evidence[a as never]!["item"]).toEqual(start.player.evidence[a as never]!["item"]);
    expect(errors(s, mark(`${NS}:ev.nothing`, { flagged: true }))).toEqual([`You don't hold record "${NS}:ev.nothing"`]);
    expect(errors(s, mark(a, { tags: [" "] })).join()).toMatch(/tag can't be empty/);
    // Its only use is this record, so it can be respelled here.
    expect(tidyTags(["LATER"], [])).toEqual(["LATER"]);
  });

  it("costs no time, leaves the log and the hidden world alone, is deterministic, and works during an interview", () => {
    const cmds = [write({ kind: "note", text: "x" }), mark(a, { flagged: true })];
    const s = run(rt, cmds, {}, start);
    expect([s.player.clock, s.player.log, s.world, s.rng]).toEqual([start.player.clock, start.player.log, start.world, start.rng]);
    expect(gameHash(s)).toBe(gameHash(run(toyRuntime(), [...FOOTAGE, ...cmds])));
    const talking = run(rt, [cmd({ type: "act", action: "campaign:act.interview", target: `${NS}:char.owner`, citations: [] }), ...cmds], {}, start);
    expect(talking.player.interviews.at(-1)!.endedAt).toBeUndefined();
    expect(talking.player.notebook).toHaveLength(1);
  });
});

describe("the notebook through the Session", () => {
  const s = openToy();
  const van = s.query({ text: "TOY-001" }).rows[0]!.id;
  const other = s.query().rows.find((r) => r.id !== van)!.id;

  it("filters evidence by flag and tag, and a saved filter keeps both", () => {
    expect(s.markRecord(van, { flagged: true, notes: "the van", tags: ["Van"] })).toEqual({ ok: true });
    s.markRecord(other, { tags: ["van", "other"] });
    expect(s.query({ flagged: true }).rows.map((r) => r.id)).toEqual([van]);
    expect(s.query({ tags: ["VAN"] }).rows.map((r) => r.id).sort()).toEqual([van, other].sort());
    expect(s.query({ tags: ["other"], flagged: true }).rows).toEqual([]);
    expect(s.tags()).toEqual([{ tag: "other", count: 1 }, { tag: "Van", count: 2 }]);
    s.saveQuery("flags", { flagged: true, tags: ["Van"] });
    expect(s.player().savedQueries[0]!.query).toEqual({ flagged: true, tags: ["Van"] });
  });

  it("gathers entries, marked records and notes on people, and searches them all", () => {
    s.addNotebookEntry({ kind: "question", text: "Where was it going?", entities: [VAN] });
    s.addNotebookEntry({ kind: "note", text: "Lock was not forced" });
    s.setNote(MAIN_ST, "Camera faces west");
    expect(s.notebook()).toMatchObject({ entries: [{ id: "n1" }, { id: "n2" }], about: [{ id: MAIN_ST, label: "Main Street", text: "Camera faces west" }] });
    expect([...s.notebook().marked].sort()).toEqual([van, other].sort());
    expect(s.notebook("forced lock")).toMatchObject({ entries: [{ id: "n2" }], marked: [], about: [] });
    expect(s.notebook("toy-001")).toMatchObject({ entries: [{ id: "n1" }], marked: [van] }); // through the van's plate
    expect(s.notebook("west").about).toHaveLength(1);
  });
});
