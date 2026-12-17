/**
 * The ONLY engine module ui/ may import (enforced by ESLint).
 *
 * Exports player-facing types and helpers. It must never export hidden data: `EvidenceHidden`,
 * relevance, `derivedFrom`, facts/truth, world runtime (counters, fired rules), behavior rules,
 * knowledge, or the loaded case. Add to this file deliberately.
 */
export type { EvidenceView } from "./model/evidence";
export type { AuthorizationKind } from "./model/legal";
export type {
  PlayerState,
  PlayerEvidenceEntry,
  ActionLogEntry,
  ActionResultCode,
  PendingRequest,
  InboxItem,
  CaseEnd,
  TimeWindow,
} from "./model/state";
// Runtime: what the player can do and what came of it. GameState itself is NOT exported: it holds
// the hidden WorldRuntime. The UI drives games through Session, which hands out only player data.
export type { Command, ActCommand, WaitCommand } from "./runtime/commands";
export type { ActionOffer, ActionTargetOffer, ActionResult, QuestionOffer } from "./runtime/game";
export type { BasisOffer } from "./runtime/legal";
export type { QueryValues, ResultNote } from "./model/state";
export type { QueryField, ColumnSpec, FieldFormat } from "./subsystems/types";
export type { RawCaseFiles, RawFile, RawSettingFiles } from "./load/case-package";
export type { LoadError } from "./load/errors";
export { openCase, Session } from "./session";
export type { CaseFiles, CaseInfo, EntityCard, EvidenceColumns, EvidenceKind, ActInput, AskInput, SessionStep, OpenResult, SaveBlob, TimelineDraft, ConnectionDraft, NotebookDraft, NotebookView, SharedRecord, FindingDraft, ReportDesk, ReportSentence, CitableCheck } from "./session";
// Timeline (milestone 6): the player's own entries and their layout. Built from player data only.
export type { TimelineEntry, TimelineLane } from "./model/timeline";
export { TIMELINE_LANES } from "./model/timeline";
export type { TimelineCard, TimelineOptions, TimelineRow, TimelineView } from "./player/timeline";
export { DEFAULT_GAP_MINUTES } from "./player/timeline";
// Person pages (milestone 6.5): what the player's own records say about someone.
export type { PersonField, PersonPage, PersonSection, PersonValue } from "./player/person";
// Board and notebook (milestone 9): the player's own cards, connections, questions, notes and marks.
export type { BoardBasis, BoardEdge, BoardNode, BoardPosition, BoardRefInput } from "./model/board";
export { BOARD_LIMIT } from "./model/board";
export type { NotebookEntry, NotebookKind } from "./model/notebook";
export type { BoardCard } from "./player/board";
export { CARD_SIZE } from "./player/board";
export type { TagCount } from "./player/notebook";
// Report and debrief (milestone 10): the player's findings, and how the case came out. Grades only: never what was true or why.
export type { Answer, Finding, SentenceBlank } from "./model/finding";
export type { Debrief } from "./assessment/debrief";
// Interviews (milestone 7): the transcripts. What people know, hide and feel stays in the engine.
export type { InterviewExchange, InterviewRecord } from "./model/interview";
// Evidence browser (milestone 5): queries over the player's records. They read only player-visible data.
export type { EvidenceQuery, EvidenceQueryInput, SavedQuery, KindRef, FieldFilter, SortSpec } from "./model/query";
export type { QueryResult, QueryRow, Match, MatchVia, Group, NearbyRow, NearbyScope } from "./query";
export { FIXED_COLUMNS, EMPTY } from "./query";
export type { GameTime, Duration } from "./model/time";
export { formatGameTime, MINUTE, HOUR, DAY } from "./model/time";
