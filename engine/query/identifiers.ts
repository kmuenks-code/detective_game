import type { IdentifierFormat } from "../subsystems/vocab-types";

/**
 * Matching identifier values (DESIGN §6.5 cross-reference) as a player would by eye: a record's
 * value against a known entity's identifier, or against a pattern the player typed.
 *
 * Plates: case and spaces are ignored. In the pattern `?` is one character and `*` any run. In the
 * record, `?` marks a character the source couldn't read, so it fits anything: a partial read only
 * says the plate *could* be this one, and the result says so (`partial`).
 */

export interface IdentifierMatch {
  /** The record's value has unread characters: it fits, but doesn't establish identity. */
  partial: boolean;
}

const norm = (s: string) => s.toUpperCase().replace(/\s+/g, "");
const escape = (c: string) => c.replace(/[.+^${}()|[\]\\*?-]/g, "\\$&");

function plateCouldBe(read: string, pattern: string): IdentifierMatch | undefined {
  const r = norm(read);
  const p = norm(pattern);
  const body = [...p].map((c) => (c === "?" ? "." : c === "*" ? ".*" : `[${escape(c)}?]`)).join("");
  if (!new RegExp(`^${body}$`).test(r)) return undefined;
  return { partial: r.includes("?") };
}

const MATCHERS: Readonly<Record<IdentifierFormat, (recordValue: string, pattern: string) => IdentifierMatch | undefined>> = {
  plate: plateCouldBe,
};

/** Whether a record's value of this format could be `pattern` (an entity's identifier, or a typed pattern). */
export function identifierMatch(format: IdentifierFormat, recordValue: string, pattern: string): IdentifierMatch | undefined {
  return MATCHERS[format](recordValue, pattern);
}

export function isIdentifierFormat(format: string): format is IdentifierFormat {
  return Object.hasOwn(MATCHERS, format);
}
