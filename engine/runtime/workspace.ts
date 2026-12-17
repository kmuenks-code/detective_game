import type { BakedCase } from "../bake/bake";
import { checkEdge, checkRef, freeSpot, keepingWords, nextEdgeId, nextNodeId, normalizeEdge, withoutNode, type BoardCheck } from "../player/board";
import { checkNotebookEntry, nextNotebookId, normalizeNotebookEntry, tidyTags } from "../player/notebook";
import { checkFinding, nextFindingId, normalizeFinding } from "../player/report";
import { checkEntry, nextEntryId, normalizeEntry, withoutEntry } from "../player/timeline";
import type { PlayerState } from "../model/state";
import { jsonClone } from "../util/clone";
import type { WorkspaceCommand } from "./commands";
import { canCite } from "./checks";
import type { StepResult } from "./game";
import { knownContext } from "./known";
import type { GameState } from "./sim";

/**
 * Workspace commands (DESIGN §6.6): the player's own notes on the case (saved filters, notes,
 * record marks, timeline, board, notebook, findings). They change player state and nothing else: no game
 * time, no action log, and they work during an interview and after the case ends. Only findings stop
 * changing, once the report is filed.
 */

/** What the board and its checks may read. */
export function boardCheck(baked: BakedCase, player: PlayerState): BoardCheck {
  return { ctx: knownContext(baked, player), record: (id) => player.evidence[id as keyof typeof player.evidence]?.item, entries: player.timeline };
}

export function workspace(baked: BakedCase, state: GameState, cmd: WorkspaceCommand): StepResult {
  // The hidden world and the records themselves can't change here, so they are shared with the old
  // state instead of copied: a long case holds thousands of records. Never write into an entry.
  const { evidence, ...rest } = state.player;
  const player: PlayerState = { ...jsonClone(rest), evidence };
  const next: GameState = { ...state, player };
  const fail = (...errors: string[]): StepResult => ({ ok: false, state, errors });
  const holds = (id: string) => id in player.evidence;
  switch (cmd.type) {
    case "set_note": {
      if (!player.knownEntities.includes(cmd.entity)) return fail(`You don't know of "${cmd.entity}"`);
      if (cmd.text.trim()) player.entityNotes[cmd.entity] = cmd.text;
      else delete player.entityNotes[cmd.entity];
      return { ok: true, state: next };
    }
    case "save_query": {
      const saved = player.savedQueries;
      const n = Math.max(0, ...saved.map((q) => Number(q.id.slice(1)))) + 1;
      saved.push({ id: `q${n}`, name: cmd.name, query: cmd.query });
      return { ok: true, state: next };
    }
    case "delete_query": {
      const i = player.savedQueries.findIndex((q) => q.id === cmd.id);
      if (i < 0) return fail(`No saved filter "${cmd.id}"`);
      player.savedQueries.splice(i, 1);
      return { ok: true, state: next };
    }
    case "timeline_add":
    case "timeline_edit": {
      const self = cmd.type === "timeline_edit" ? cmd.id : undefined;
      const i = self === undefined ? -1 : player.timeline.findIndex((e) => e.id === self);
      if (self !== undefined && i < 0) return fail(`No timeline entry "${self}"`);
      const errors = checkEntry(cmd.entry, { ctx: knownContext(baked, player), holds, entries: player.timeline }, self);
      if (errors.length) return fail(...errors);
      if (self === undefined) player.timeline.push(normalizeEntry(nextEntryId(player.timeline), cmd.entry));
      else player.timeline[i] = normalizeEntry(self, cmd.entry);
      return { ok: true, state: next };
    }
    case "timeline_delete": {
      if (!player.timeline.some((e) => e.id === cmd.id)) return fail(`No timeline entry "${cmd.id}"`);
      player.board = keepingWords(player.board, player.timeline.find((e) => e.id === cmd.id)!);
      player.timeline = withoutEntry(player.timeline, cmd.id);
      return { ok: true, state: next };
    }
    case "mark_record": {
      const e = player.evidence[cmd.evidence];
      if (!e) return fail(`You don't hold record "${cmd.evidence}"`);
      const others = Object.entries(player.evidence).flatMap(([id, x]) => (id === cmd.evidence ? [] : x.tags));
      const marked = { item: e.item, flagged: cmd.marks.flagged, notes: cmd.marks.notes.trim() ? cmd.marks.notes : "", tags: tidyTags(cmd.marks.tags, others) };
      player.evidence = { ...evidence, [cmd.evidence]: marked };
      return { ok: true, state: next };
    }
    case "board_add": {
      const errors = checkRef(cmd.ref, player.board, boardCheck(baked, player));
      if (errors.length) return fail(...errors);
      player.board.nodes.push({ id: nextNodeId(player.board), ref: cmd.ref, at: cmd.at ?? freeSpot(player.board) });
      return { ok: true, state: next };
    }
    case "board_edit": {
      const node = player.board.nodes.find((n) => n.id === cmd.id);
      if (!node) return fail(`No card "${cmd.id}" on the board`);
      if (cmd.text !== undefined) {
        if (node.ref.kind !== "text") return fail("Only a card in your own words can be rewritten");
        node.ref.text = cmd.text;
      }
      if (cmd.at) node.at = cmd.at;
      return { ok: true, state: next };
    }
    case "board_remove": {
      if (!player.board.nodes.some((n) => n.id === cmd.id)) return fail(`No card "${cmd.id}" on the board`);
      player.board = withoutNode(player.board, cmd.id);
      return { ok: true, state: next };
    }
    case "board_connect":
    case "board_edit_connection": {
      const { board } = player;
      const self = cmd.type === "board_edit_connection" ? cmd.id : undefined;
      const i = self === undefined ? -1 : board.edges.findIndex((e) => e.id === self);
      if (self !== undefined && i < 0) return fail(`No connection "${self}" on the board`);
      const errors = checkEdge(cmd.edge, board, boardCheck(baked, player));
      if (errors.length) return fail(...errors);
      if (self === undefined) board.edges.push(normalizeEdge(nextEdgeId(board), cmd.edge));
      else board.edges[i] = normalizeEdge(self, cmd.edge);
      return { ok: true, state: next };
    }
    case "board_disconnect": {
      const i = player.board.edges.findIndex((e) => e.id === cmd.id);
      if (i < 0) return fail(`No connection "${cmd.id}" on the board`);
      player.board.edges.splice(i, 1);
      return { ok: true, state: next };
    }
    case "notebook_add":
    case "notebook_edit": {
      const self = cmd.type === "notebook_edit" ? cmd.id : undefined;
      const i = self === undefined ? -1 : player.notebook.findIndex((e) => e.id === self);
      if (self !== undefined && i < 0) return fail(`No notebook entry "${self}"`);
      const errors = checkNotebookEntry(cmd.entry, knownContext(baked, player), holds);
      if (errors.length) return fail(...errors);
      if (self === undefined) player.notebook.push(normalizeNotebookEntry(nextNotebookId(player.notebook), player.clock, cmd.entry));
      else player.notebook[i] = normalizeNotebookEntry(self, player.notebook[i]!.at, cmd.entry);
      return { ok: true, state: next };
    }
    case "notebook_delete": {
      const i = player.notebook.findIndex((e) => e.id === cmd.id);
      if (i < 0) return fail(`No notebook entry "${cmd.id}"`);
      player.notebook.splice(i, 1);
      return { ok: true, state: next };
    }
    case "finding_add":
    case "finding_edit":
    case "finding_delete": {
      const rules = baked.worldRules.assessment;
      if (!rules) return fail("This case has no report");
      if (player.filedAt !== undefined) return fail("Your report is filed: it can't be changed any more");
      const self = cmd.type === "finding_add" ? undefined : cmd.id;
      const i = self === undefined ? -1 : player.findings.findIndex((f) => f.id === self);
      if (self !== undefined && i < 0) return fail(`No finding "${self}"`);
      if (cmd.type === "finding_delete") {
        player.findings.splice(i, 1);
        return { ok: true, state: next };
      }
      const errors = checkFinding(cmd.finding, { rules, ctx: knownContext(baked, player), holds, isCheck: (seq) => canCite(baked, player, seq), findings: player.findings }, self);
      if (errors.length) return fail(...errors);
      if (self === undefined) player.findings.push(normalizeFinding(nextFindingId(player.findings), player.clock, cmd.finding));
      else player.findings[i] = normalizeFinding(self, player.findings[i]!.at, cmd.finding);
      return { ok: true, state: next };
    }
  }
}
