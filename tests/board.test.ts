import { describe, expect, it } from "vitest";
import { CARD_SIZE, freeSpot } from "../engine/player/board";
import type { Command } from "../engine/runtime/commands";
import { fromSave, gameHash, startGame, step, toSave, type GameState } from "../engine/runtime/game";
import { run, toyRuntime, V, WAIT } from "./helpers";
import { openToy } from "./session.helpers";

const NS = "case-000";
const VAN = `${NS}:veh.van`;
const EMPLOYEE = `${NS}:char.employee`;
const MAIN_ST = `${NS}:loc.main_street`;
const FOOTAGE: Command[] = [
  V(MAIN_ST),
  { type: "act", action: "campaign:act.request_footage" as never, target: `${NS}:src.main_st_camera` as never, window: { from: -480, to: -360 }, citations: [] },
  { type: "wait", until: "inbox" },
];
const cmd = (c: Record<string, unknown>) => c as never as Command;
const put = (ref: Record<string, unknown>, at?: { x: number; y: number }) => cmd({ type: "board_add", ref, ...(at ? { at } : {}) });
const entity = (id: string) => put({ kind: "entity", entity: id });
const words = (text: string) => put({ kind: "text", text });
const link = (edge: Record<string, unknown>) => cmd({ type: "board_connect", edge });

describe("board commands", () => {
  const rt = toyRuntime();
  const start = run(rt, FOOTAGE);
  const record = Object.keys(start.player.evidence)[0]!;
  const errors = (s: GameState, c: Command) => {
    const r = step(rt, s, c);
    return r.ok ? [] : r.errors;
  };

  it("puts people, places, records, timeline entries and the player's words on the board, each thing once", () => {
    const s = run(rt, [cmd({ type: "timeline_add", entry: { lane: "hypothesis", from: 0, text: "Van taken" } }), entity(EMPLOYEE), entity(MAIN_ST), put({ kind: "record", evidence: record }), put({ kind: "event", entry: "t1" }), words("man in a cap"), words("man in a cap")], {}, start);
    expect(s.player.board.nodes.map((n) => [n.id, n.ref.kind])).toEqual([["b1", "entity"], ["b2", "entity"], ["b3", "record"], ["b4", "event"], ["b5", "text"], ["b6", "text"]]);
    for (const again of [entity(EMPLOYEE), put({ kind: "record", evidence: record }), put({ kind: "event", entry: "t1" })]) expect(errors(s, again)).toEqual(["That is on the board already"]);
  });

  it("refuses what the player doesn't know, hold or have", () => {
    expect(errors(start, entity(`${NS}:char.neighbor`))).toEqual([`You don't know "${NS}:char.neighbor"`]);
    expect(errors(start, put({ kind: "record", evidence: `${NS}:ev.nothing` }))).toEqual([`You don't hold record "${NS}:ev.nothing"`]);
    expect(errors(start, put({ kind: "event", entry: "t4" }))).toEqual(['No timeline entry "t4"']);
    expect(errors(start, words("  ")).join()).toMatch(/Write something on the card/);
    expect(errors(start, put({ kind: "text", text: "x" }, { x: 1.5, y: 0 })).length).toBeGreaterThan(0);
    expect(errors(start, cmd({ type: "board_remove", id: "b9" }))).toEqual(['No card "b9" on the board']);
    expect(errors(start, cmd({ type: "board_edit", id: "b9", text: "x" }))).toEqual(['No card "b9" on the board']);
    expect(errors(start, cmd({ type: "board_disconnect", id: "l9" }))).toEqual(['No connection "l9" on the board']);
  });

  it("moves cards, and rewrites only those in the player's words", () => {
    const s = run(rt, [words("man in a cap"), entity(VAN), cmd({ type: "board_edit", id: "b1", at: { x: 400, y: 90 } }), cmd({ type: "board_edit", id: "b1", text: "tall man in a cap" })], {}, start);
    expect(s.player.board.nodes[0]).toEqual({ id: "b1", ref: { kind: "text", text: "tall man in a cap" }, at: { x: 400, y: 90 } });
    expect(errors(s, cmd({ type: "board_edit", id: "b2", text: "x" }))).toEqual([expect.stringMatching(/your own words/)]);
  });

  it("places new cards where no card is", () => {
    const s = run(rt, [...Array.from({ length: 9 }, (_, i) => words(`card ${i}`)), words("in the way"), cmd({ type: "board_edit", id: "b10", at: { x: 60, y: 300 } }), words("last")], {}, start);
    const { nodes } = s.player.board;
    for (const a of nodes.slice(0, 9)) for (const b of nodes.slice(0, 9)) {
      if (a !== b) expect(Math.abs(a.at.x - b.at.x) >= CARD_SIZE.width || Math.abs(a.at.y - b.at.y) >= CARD_SIZE.height).toBe(true);
    }
    expect(freeSpot({ nodes: [], edges: [] })).toEqual({ x: 20, y: 20 });
  });

  it("connects cards: evidence needs a record, a theory doesn't", () => {
    const s = run(rt, [entity(VAN), entity(MAIN_ST), link({ from: "b1", to: "b2", basis: "evidence", label: " seen at ", evidence: [record, record] }), link({ from: "b2", to: "b1", basis: "theory" })], {}, start);
    expect(s.player.board.edges).toEqual([
      { id: "l1", from: "b1", to: "b2", label: "seen at", arrow: false, basis: "evidence", evidence: [record] },
      { id: "l2", from: "b2", to: "b1", label: "", arrow: false, basis: "theory", evidence: [] },
    ]);
    expect(errors(s, link({ from: "b1", to: "b2", basis: "evidence" }))).toEqual([expect.stringMatching(/needs at least one record/)]);
    expect(errors(s, link({ from: "b1", to: "b1", basis: "theory" }))).toEqual(["A card can't be connected to itself"]);
    expect(errors(s, link({ from: "b1", to: "b7", basis: "theory" }))).toEqual(['No card "b7" on the board']);
    expect(errors(s, link({ from: "b1", to: "b2", basis: "theory", evidence: [`${NS}:ev.nothing`] }))).toEqual([`You don't hold record "${NS}:ev.nothing"`]);
    const edited = run(rt, [cmd({ type: "board_edit_connection", id: "l2", edge: { from: "b1", to: "b2", basis: "theory", arrow: true, label: "left from" } }), cmd({ type: "board_disconnect", id: "l1" })], {}, s);
    expect(edited.player.board.edges).toEqual([{ id: "l2", from: "b1", to: "b2", label: "left from", arrow: true, basis: "theory", evidence: [] }]);
    expect(errors(s, cmd({ type: "board_edit_connection", id: "l9", edge: { from: "b1", to: "b2", basis: "theory" } }))).toEqual(['No connection "l9" on the board']);
  });

  it("removing a card removes its connections; deleting a timeline entry keeps them", () => {
    const s = run(
      rt,
      [cmd({ type: "timeline_add", entry: { lane: "hypothesis", from: 0, text: "Van taken" } }), entity(VAN), put({ kind: "event", entry: "t1" }), entity(MAIN_ST), link({ from: "b1", to: "b2", basis: "theory" }), link({ from: "b1", to: "b3", basis: "theory" })],
      {},
      start,
    );
    expect(run(rt, [cmd({ type: "board_remove", id: "b3" })], {}, s).player.board).toMatchObject({ nodes: [{ id: "b1" }, { id: "b2" }], edges: [{ id: "l1" }] });
    // The next entry takes the id t1 again: the old card must not turn into it.
    const gone = run(rt, [cmd({ type: "timeline_delete", id: "t1" }), cmd({ type: "timeline_add", entry: { lane: "hypothesis", from: 5, text: "Something else" } })], {}, s);
    expect(gone.player.timeline.map((e) => e.id)).toEqual(["t1"]);
    expect(gone.player.board.nodes[1]!.ref).toEqual({ kind: "text", text: "Van taken" });
    expect(gone.player.board.edges).toHaveLength(2);
  });

  it("costs no time, leaves the log and the hidden world alone, and works after the case ends", () => {
    const cmds = [entity(VAN), entity(MAIN_ST), link({ from: "b1", to: "b2", basis: "theory" }), cmd({ type: "board_edit", id: "b1", at: { x: 5, y: 5 } })];
    const s = run(rt, cmds, {}, start);
    expect(s.player.clock).toBe(start.player.clock);
    expect(s.player.log).toEqual(start.player.log);
    expect(s.world).toEqual(start.world);
    expect(s.rng).toEqual(start.rng);
    expect(start.player.board.nodes).toEqual([]); // the state passed in isn't changed
    const ended = run(rt, [WAIT(3000)], {}, start);
    expect(ended.player.ended).toBeDefined();
    expect(run(rt, cmds, {}, ended).player.board.nodes).toHaveLength(2);
  });

  it("is deterministic and survives a save", () => {
    const cmds = [...FOOTAGE, entity(VAN), words("someone"), link({ from: "b1", to: "b2", basis: "theory", label: "drove" })];
    const a = run(rt, cmds);
    expect(gameHash(a)).toBe(gameHash(run(toyRuntime(), cmds)));
    const back = fromSave(rt, JSON.parse(JSON.stringify(toSave(rt, a))));
    expect(gameHash(back)).toBe(gameHash(a));
    expect(startGame(rt).player.board).toEqual({ nodes: [], edges: [] });
  });
});

describe("the board through the Session", () => {
  const s = openToy();
  const van = s.query({ text: "TOY-001" }).rows[0]!.id;

  it("words each kind of card from what the player knows", () => {
    expect(s.addTimelineEntry(s.draftFromRecord(van)!).ok).toBe(true);
    for (const ref of [{ kind: "entity", entity: VAN }, { kind: "entity", entity: MAIN_ST }, { kind: "record", evidence: van }, { kind: "event", entry: "t1" }, { kind: "text", text: "someone in a cap" }, { kind: "entity", entity: EMPLOYEE }] as const) {
      expect(s.addToBoard(ref)).toMatchObject({ ok: true });
    }
    const cards = s.boardCards();
    expect(cards.map((c) => [c.what, c.title])).toEqual([
      ["vehicle", expect.stringMatching(/TOY-001/)],
      ["place", "Main Street"],
      ["record", "Vehicle on camera"],
      ["timeline, unverified", expect.stringMatching(/^Vehicle on camera/)],
      ["your words", "someone in a cap"],
      ["person", expect.any(String)],
    ]);
    expect(cards[2]!.detail).toMatch(/^D0 00:11 · .*TOY-001/);
    expect(s.cardFor({ kind: "entity", entity: VAN })!.id).toBe("b1");
    expect(s.cardFor({ kind: "text", text: "someone in a cap" })).toBeUndefined();
  });

  it("offers the held records that involve both things, in time order, and says only how they match", () => {
    const shared = s.recordsFor("b1", "b2");
    const both = new Set(s.involving(MAIN_ST).rows.map((r) => r.id));
    expect(shared.map((r) => r.id)).toEqual(s.involving(VAN).rows.map((r) => r.id).filter((id) => both.has(id)));
    expect(shared.map((r) => r.id)).toContain(van);
    const times = shared.map((r) => s.player().evidence[r.id as keyof object]!["item"]["eventTime"] as number);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    for (const r of shared) {
      expect(Object.keys(r).sort()).toEqual(["id", "matches"]);
      expect(new Set(r.matches.map((m) => m.entity))).toEqual(new Set([VAN, MAIN_ST]));
    }
    expect(s.recordsFor("b2", "b1").map((r) => r.id)).toEqual(shared.map((r) => r.id));
  });

  it("offers a record's own card, and what a timeline entry cites; nothing for the player's words", () => {
    expect(s.recordsFor("b3", "b6")).toEqual([{ id: van, matches: [] }]);
    expect(s.recordsFor("b5", "b4")).toEqual([{ id: van, matches: [] }]);
    expect(s.recordsFor("b5", "b6")).toEqual([]);
    expect(s.recordsFor("b5", "b77")).toEqual([]);
  });
});
