import { z } from "zod";
import { BoardEdgeId, BoardEdgeInput, BoardNodeId, BoardPosition, BoardRef } from "../model/board";
import { FindingId, FindingInput } from "../model/finding";
import { ActId, EntityId, EvId, TopicId } from "../model/ids";
import { AuthorizationKind } from "../model/legal";
import { NotebookEntryId, NotebookEntryInput, RecordMarks } from "../model/notebook";
import { EvidenceQuery } from "../model/query";
import { TimeWindow } from "../model/state";
import { TimelineEntryId, TimelineEntryInput } from "../model/timeline";

/**
 * Player commands: plain JSON, so a run can be saved, scripted and replayed.
 * The same seed and the same commands always give the same game (DESIGN §2.3).
 */

export const ActCommand = z.strictObject({
  type: z.literal("act"),
  action: ActId,
  target: EntityId.optional(),
  /** For actions that compare two things: the second one. */
  against: EntityId.optional(),
  window: TimeWindow.optional(),
  /** The legal basis the player invokes, for actions that need one. */
  authorization: AuthorizationKind.optional(),
  /** For consent: the person who agreed to it, or the organization to ask. */
  consentFrom: EntityId.optional(),
  /** Records cited as grounds for a subpoena, a warrant or an emergency entry. */
  citations: z.array(EvId).default([]),
  /** For actions with a query (a plate search...): the query's fields. */
  query: z.record(z.string(), z.json()).optional(),
});
export type ActCommand = z.infer<typeof ActCommand>;

/** Let time pass: a number of minutes, or until the next records request arrives in the inbox. */
export const WaitCommand = z.union([
  z.strictObject({ type: z.literal("wait"), minutes: z.number().int().positive() }),
  z.strictObject({ type: z.literal("wait"), until: z.literal("inbox") }),
]);
export type WaitCommand = z.infer<typeof WaitCommand>;

/**
 * During an interview (an `act` with the interview action opens one). Any other action, or waiting,
 * ends it first; workspace commands don't.
 */
export const InterviewAskCommand = z.strictObject({
  type: z.literal("interview_ask"),
  topic: TopicId,
  /** For questions about someone or something the player knows. */
  subject: EntityId.optional(),
  /** For questions about a stretch of time. */
  window: TimeWindow.optional(),
  /** Ask harder: opens what they keep back, at a cost to how willing they are. */
  press: z.boolean().default(false),
});
export const InterviewPresentCommand = z.strictObject({ type: z.literal("interview_present"), evidence: EvId });
export const InterviewEndCommand = z.strictObject({ type: z.literal("interview_end") });

export type InterviewCommand = z.infer<typeof InterviewAskCommand> | z.infer<typeof InterviewPresentCommand> | z.infer<typeof InterviewEndCommand>;
export const INTERVIEW_COMMANDS: readonly string[] = ["interview_ask", "interview_present", "interview_end"] satisfies InterviewCommand["type"][];

/**
 * Files the report: every finding marked for it, as it stands. Final, and the end of the
 * investigation. It can also be filed once the case has closed by itself.
 */
export const FileReportCommand = z.strictObject({ type: z.literal("file_report") });

/** Saves an evidence-browser filter (workspace: no game time, not in the action log). */
export const SaveQueryCommand = z.strictObject({ type: z.literal("save_query"), name: z.string().trim().min(1), query: EvidenceQuery });
export type SaveQueryCommand = z.infer<typeof SaveQueryCommand>;

export const DeleteQueryCommand = z.strictObject({ type: z.literal("delete_query"), id: z.string() });
export type DeleteQueryCommand = z.infer<typeof DeleteQueryCommand>;

/** Timeline entries (workspace: no game time, not in the action log). `edit` replaces the whole entry. */
export const TimelineAddCommand = z.strictObject({ type: z.literal("timeline_add"), entry: TimelineEntryInput });
export type TimelineAddCommand = z.infer<typeof TimelineAddCommand>;

export const TimelineEditCommand = z.strictObject({ type: z.literal("timeline_edit"), id: TimelineEntryId, entry: TimelineEntryInput });
export type TimelineEditCommand = z.infer<typeof TimelineEditCommand>;

export const TimelineDeleteCommand = z.strictObject({ type: z.literal("timeline_delete"), id: TimelineEntryId });
export type TimelineDeleteCommand = z.infer<typeof TimelineDeleteCommand>;

/** Replaces the player's notes on something they know (workspace). Empty text removes them. */
export const SetNoteCommand = z.strictObject({ type: z.literal("set_note"), entity: EntityId, text: z.string() });
export type SetNoteCommand = z.infer<typeof SetNoteCommand>;

/** Replaces what the player put on a record they hold: its flag, note and tags together (workspace). */
export const MarkRecordCommand = z.strictObject({ type: z.literal("mark_record"), evidence: EvId, marks: RecordMarks });

/** Puts a card on the board (workspace). Without `at` it goes to the first free spot. */
export const BoardAddCommand = z.strictObject({ type: z.literal("board_add"), ref: BoardRef, at: BoardPosition.optional() });
/** Moves a card, or rewrites one in the player's own words. */
export const BoardEditCommand = z.strictObject({ type: z.literal("board_edit"), id: BoardNodeId, at: BoardPosition.optional(), text: z.string().trim().min(1, "Write something on the card").optional() });
/** Takes a card off the board, with its connections. */
export const BoardRemoveCommand = z.strictObject({ type: z.literal("board_remove"), id: BoardNodeId });
export const BoardConnectCommand = z.strictObject({ type: z.literal("board_connect"), edge: BoardEdgeInput });
/** Replaces the whole connection. */
export const BoardEditConnectionCommand = z.strictObject({ type: z.literal("board_edit_connection"), id: BoardEdgeId, edge: BoardEdgeInput });
export const BoardDisconnectCommand = z.strictObject({ type: z.literal("board_disconnect"), id: BoardEdgeId });

/** Notebook entries (workspace). `edit` replaces the whole entry but keeps when it was written. */
export const NotebookAddCommand = z.strictObject({ type: z.literal("notebook_add"), entry: NotebookEntryInput });
export const NotebookEditCommand = z.strictObject({ type: z.literal("notebook_edit"), id: NotebookEntryId, entry: NotebookEntryInput });
export const NotebookDeleteCommand = z.strictObject({ type: z.literal("notebook_delete"), id: NotebookEntryId });

/** Findings (workspace): theories, and what goes in the report. `edit` replaces the whole finding but keeps when it was first written. */
export const FindingAddCommand = z.strictObject({ type: z.literal("finding_add"), finding: FindingInput });
export const FindingEditCommand = z.strictObject({ type: z.literal("finding_edit"), id: FindingId, finding: FindingInput });
export const FindingDeleteCommand = z.strictObject({ type: z.literal("finding_delete"), id: FindingId });

const WorkspaceCommand = z.discriminatedUnion("type", [
  SetNoteCommand,
  SaveQueryCommand,
  DeleteQueryCommand,
  TimelineAddCommand,
  TimelineEditCommand,
  TimelineDeleteCommand,
  MarkRecordCommand,
  BoardAddCommand,
  BoardEditCommand,
  BoardRemoveCommand,
  BoardConnectCommand,
  BoardEditConnectionCommand,
  BoardDisconnectCommand,
  NotebookAddCommand,
  NotebookEditCommand,
  NotebookDeleteCommand,
  FindingAddCommand,
  FindingEditCommand,
  FindingDeleteCommand,
]);
export type WorkspaceCommand = z.infer<typeof WorkspaceCommand>;
export const WORKSPACE_COMMANDS: readonly string[] = WorkspaceCommand.options.map((o) => o.shape.type.value);

export const Command = z.union([
  ActCommand,
  WaitCommand,
  InterviewAskCommand,
  InterviewPresentCommand,
  InterviewEndCommand,
  FileReportCommand,
  WorkspaceCommand,
]);
export type Command = z.infer<typeof Command>;

/** A replayable script (`case:run --script`). */
export const CommandScript = z.strictObject({
  description: z.string().optional(),
  /** Defaults to the case's bake seed. */
  seed: z.string().optional(),
  campaignFlags: z.record(z.string(), z.boolean()).optional(),
  commands: z.array(Command),
});
export type CommandScript = z.infer<typeof CommandScript>;
