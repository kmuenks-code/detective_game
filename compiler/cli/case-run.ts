/**
 * Usage: npm run case:run -- <case-dir> --script <script.json> [--god] [--rules <world-rules.json>]
 * Replays a command script against a case and prints each step. Exits 1 if a command is
 * rejected or the run's log fails validation.
 *   --god   also show what the player can't see: rules fired, events appended, counters, schedule
 */
import { readFileSync } from "node:fs";
import { formatError } from "../../engine/load/errors";
import { caseTimeFormatter } from "../../engine/model/calendar";
import { CommandScript, type Command } from "../../engine/runtime/commands";
import { assessmentOf, debriefOf, gameHash, makeRuntime, startGame, step, type GameState } from "../../engine/runtime/game";
import { DEFAULT_WORLD_RULES, loadAndBake } from "../check-case";
import { validateRun } from "../validate/run";

const USAGE = "Usage: npm run case:run -- <case-dir> --script <script.json> [--god] [--rules <world-rules.json>]";

const args = process.argv.slice(2);
let caseDir: string | undefined;
let scriptPath: string | undefined;
let rulesPath = DEFAULT_WORLD_RULES;
let god = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i]!;
  if (a === "--god") god = true;
  else if (a === "--script") scriptPath = args[++i];
  else if (a === "--rules") rulesPath = args[++i] ?? rulesPath;
  else caseDir = a;
}
if (!caseDir || !scriptPath) {
  console.error(USAGE);
  process.exit(2);
}

const script = CommandScript.parse(JSON.parse(readFileSync(scriptPath, "utf8")));
const baked = loadAndBake(caseDir, rulesPath);
const rt = makeRuntime(baked);
const t = caseTimeFormatter(baked.manifest);

function describe(c: Command): string {
  if (c.type === "wait") return "minutes" in c ? `wait ${c.minutes} min` : "wait for the inbox";
  if (c.type === "interview_ask") return `${c.press ? "press" : "ask"} ${c.topic}${c.subject ? ` about ${c.subject}` : ""}${c.window ? ` [${t(c.window.from)} … ${t(c.window.to)}]` : ""}`;
  if (c.type === "interview_present") return `show ${c.evidence}`;
  if (c.type === "interview_end") return "end the interview";
  if (c.type === "set_note") return `note on ${c.entity}`;
  if (c.type === "save_query") return `save filter "${c.name}"`;
  if (c.type === "delete_query") return `delete filter ${c.id}`;
  if (c.type === "timeline_add") return `timeline: add ${c.entry.lane} entry at ${t(c.entry.from)} "${c.entry.text}"`;
  if (c.type === "timeline_edit") return `timeline: edit ${c.id} (${c.entry.lane}, ${t(c.entry.from)})`;
  if (c.type === "timeline_delete") return `timeline: delete ${c.id}`;
  if (c.type === "mark_record") return `mark ${c.evidence}${c.marks?.flagged ? " flagged" : ""}${c.marks?.tags?.length ? ` [${c.marks.tags.join(", ")}]` : ""}`;
  if (c.type === "board_add") return `board: add ${c.ref.kind === "entity" ? c.ref.entity : c.ref.kind === "record" ? c.ref.evidence : c.ref.kind === "event" ? c.ref.entry : `"${c.ref.text}"`}`;
  if (c.type === "board_edit") return `board: ${c.text === undefined ? "move" : "rewrite"} ${c.id}`;
  if (c.type === "board_remove") return `board: remove ${c.id}`;
  if (c.type === "board_connect") return `board: connect ${c.edge.from} and ${c.edge.to} (${c.edge.basis}) "${c.edge.label}"`;
  if (c.type === "board_edit_connection") return `board: edit connection ${c.id} (${c.edge.basis}) "${c.edge.label}"`;
  if (c.type === "board_disconnect") return `board: delete connection ${c.id}`;
  if (c.type === "notebook_add") return `notebook: add ${c.entry.kind} "${c.entry.text}"`;
  if (c.type === "notebook_edit") return `notebook: edit ${c.id}`;
  if (c.type === "notebook_delete") return `notebook: delete ${c.id}`;
  if (c.type === "finding_add") return `${c.finding.inReport ? "report" : "theory"}: ${c.finding.sentence} ${JSON.stringify(c.finding.answers)}`;
  if (c.type === "finding_edit") return `finding: edit ${c.id}`;
  if (c.type === "finding_delete") return `finding: delete ${c.id}`;
  if (c.type === "file_report") return "file the report";
  const parts: string[] = [c.action];
  if (c.target) parts.push(`→ ${c.target}`);
  if (c.against) parts.push(`against ${c.against}`);
  if (c.window) parts.push(`[${t(c.window.from)} … ${t(c.window.to)}]`);
  if (c.authorization) parts.push(`(${c.authorization}${c.consentFrom ? ` from ${c.consentFrom}` : ""}${c.citations.length ? `, citing ${c.citations.join(", ")}` : ""})`);
  return parts.join(" ");
}

/** What changed in the hidden world between two states (god mode). */
function worldDiff(prev: GameState, next: GameState): string[] {
  const out: string[] = [];
  for (const r of next.world.firedRules.slice(prev.world.firedRules.length)) out.push(`rule fired   ${t(r.at)}  ${r.id}`);
  for (const e of next.world.appendedEvents.slice(prev.world.appendedEvents.length)) {
    out.push(`event        ${t(e.t)}  ${e.id} (${e.type}${e.location ? ` @ ${e.location}` : ""})`);
  }
  for (const [id, st] of Object.entries(next.world.scheduleDone)) {
    if (!prev.world.scheduleDone[id as keyof typeof prev.world.scheduleDone]) out.push(`schedule     ${id}: ${st}`);
  }
  for (const [id, v] of Object.entries(next.world.counters)) {
    const before = prev.world.counters[id as keyof typeof prev.world.counters];
    if (before !== v) out.push(`counter      ${id}: ${before} → ${v}`);
  }
  for (const [id, loc] of Object.entries(next.world.entityLocations)) {
    if (prev.world.entityLocations[id as keyof typeof prev.world.entityLocations] !== loc) out.push(`moved        ${id} → ${loc}`);
  }
  return out;
}

function playerDiff(prev: GameState, next: GameState): string[] {
  const out: string[] = [];
  const known = new Set(prev.player.knownEntities);
  const learned = next.player.knownEntities.filter((id) => !known.has(id));
  if (learned.length) out.push(`learned      ${learned.join(", ")}`);
  for (const item of next.player.inbox.slice(prev.player.inbox.length)) {
    if (item.kind === "tip") {
      const tip = next.player.evidence[item.evidence[0]!]!.item.data;
      out.push(`tip          ${t(item.at)}  from ${String(tip["from"] ?? "an unknown number")}${tip["name"] ? ` (${String(tip["name"])})` : ""}: “${String(tip["tip"])}”`);
      continue;
    }
    out.push(`inbox        ${t(item.at)}  #${item.seq} ${item.actionId}: ${item.evidence.length} evidence item(s)${item.notes.map((n) => `; ${n.code}${n.code === "denied" ? ` (${n.reason})` : n.code === "granted" && n.standing ? " (go and do it)" : ""}`).join("")}`);
  }
  for (const h of next.player.held.slice(prev.player.held.length)) out.push(`taken        ${h.what}`);
  for (const who of next.player.found.slice(prev.player.found.length)) out.push(`found        ${t(who.at)}  ${who.who}`);
  for (const x of next.player.custody.slice(prev.player.custody.length)) out.push(`in custody   ${t(x.at)}  ${x.who}`);
  // What was said. The record an interview goes on in is the last one, or the one before a new one.
  next.player.interviews.forEach((i, n) => {
    for (const x of i.exchanges.slice(prev.player.interviews[n]?.exchanges.length ?? 0)) {
      if (x.question) out.push(`Q            ${x.question}`);
      for (const line of x.answer) out.push(`${i.character.split(".").at(-1)!.padEnd(12)} “${line}”`);
      if (x.evidence.length) out.push(`statement    ${x.evidence.join(", ")}`);
    }
    if (i.endedBy && !prev.player.interviews[n]?.endedBy) out.push(`interview    ended by the ${i.endedBy === "player" ? "player" : i.endedBy === "left" ? "person, who had to leave" : "person"}`);
  });
  return out;
}

/** Hidden: how the people interviewed feel about the player (god mode). */
function stanceDiff(prev: GameState, next: GameState): string[] {
  return Object.entries(next.world.interviews).flatMap(([id, m]) => {
    const before = prev.world.interviews[id as keyof typeof prev.world.interviews]?.stance;
    const now = m.stance;
    if (before && before.cooperation === now.cooperation && before.nervousness === now.nervousness && before.trust === now.trust) return [];
    return [`stance       ${id}: cooperation ${now.cooperation}, nervousness ${now.nervousness}, trust ${now.trust}`];
  });
}

let state = startGame(rt, { ...(script.seed ? { seed: script.seed } : {}), campaign: { flags: script.campaignFlags ?? {} } });
console.log(`${baked.manifest.id} "${baked.manifest.title}"${script.description ? `: ${script.description}` : ""}`);
console.log(`start        ${t(0)}  at ${state.player.location ?? "(nowhere yet)"}`);
if (god) {
  console.log(`  · counters   ${JSON.stringify(state.world.counters)}`);
  const blank: GameState = { ...state, world: { ...state.world, firedRules: [], appendedEvents: [], scheduleDone: {} } };
  for (const line of worldDiff(blank, state)) console.log(`  · ${line}`);
}

let failed = false;
for (const cmd of script.commands) {
  // Once the case is over only the report is left to finish and file.
  if (state.player.ended && cmd.type !== "file_report" && !cmd.type.startsWith("finding_")) continue;
  const r = step(rt, state, cmd);
  if (!r.ok) {
    console.log(`✗ ${describe(cmd)}\n    ${r.errors.join("\n    ")}`);
    failed = true;
    break;
  }
  const note = r.result ? `  [${r.result.code}${r.result.readyAt !== undefined ? `, results at ${t(r.result.readyAt)}` : ""}]` : "";
  console.log(`${t(r.state.player.clock)}  ${describe(cmd)}${note}`);
  for (const line of playerDiff(state, r.state)) console.log(`    ${line}`);
  if (god) for (const line of [...worldDiff(state, r.state), ...stanceDiff(state, r.state)]) console.log(`  · ${line}`);
  state = r.state;
}

const end = state.player.ended;
const outcome = baked.outcomes.find((o) => o.id === end?.outcome);
console.log(end ? `ended        ${t(end.at)}  by ${end.by}: ${outcome ? `${outcome.label} (${outcome.id})` : "no outcome"}` : `not ended    clock at ${t(state.player.clock)}`);
const said = debriefOf(rt, state);
if (said?.ending) console.log(`ending       ${said.ending}`);
if (said?.report) {
  console.log(`report       filed ${t(said.report.filedAt)}; ${said.report.missing} important matter(s) left out`);
  console.log(`overall      ${said.report.overall}`);
  const graded = assessmentOf(rt, state)!;
  for (const f of state.player.findings.filter((x) => x.inReport)) {
    const g = graded.findings.find((x) => x.id === f.id)!;
    console.log(`  ${f.id.padEnd(4)} ${g.grade}${god && g.reason ? ` (${g.reason})` : ""}: ${f.sentence} ${JSON.stringify(f.answers)}`);
  }
  for (const h of said.report.hints) console.log(`hint         ${h}`);
  if (god) console.log(`established  ${graded.established.join(", ") || "nothing"}`);
}
if (god) console.log(`counters     ${JSON.stringify(state.world.counters)}`);
console.log(`state hash   ${gameHash(state)}`);

const findings = validateRun(baked, state).filter((f) => f.severity === "error");
if (findings.length) {
  console.log(`✗ run log invalid (${findings.length}):`);
  for (const f of findings) console.log(`  ${formatError(f)}`);
  failed = true;
} else console.log("✓ run log valid (baked + appended events pass physical and knowledge checks; every evidence item traces to events its source could record)");

process.exit(failed ? 1 : 0);
