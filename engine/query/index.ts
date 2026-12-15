/**
 * Query and cross-reference over the player's records (DESIGN §4 `/query`, §6.5). Reads only
 * `EvidenceView`s and a `QueryContext` of player-visible data; ESLint keeps hidden data out.
 */
export type { KnownEntity, KindSpec, QueryContext } from "./context";
export { identifierMatch } from "./identifiers";
export { FIXED_COLUMNS, cellText, cellValues, columnsOf, summary, EMPTY } from "./render";
export { runQuery, involvement, compareBy, type Match, type MatchVia, type QueryRow, type QueryResult } from "./run";
export { groupBy, type Group } from "./group";
export { nearby, type NearbyRow, type NearbyScope } from "./nearby";
