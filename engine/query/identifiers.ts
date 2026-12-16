import type { IdentifierFormat } from "../subsystems/vocab-types";

/**
 * Matching identifier values (DESIGN §6.5 cross-reference) as a player would by eye: a record's
 * value against a known entity's identifier, or against a pattern the player typed.
 *
 * Plates: case and spaces are ignored. In the pattern `?` is one character and `*` any run. In the
 * record, `?` marks a character the source couldn't read, so it fits anything: a partial read only
 * says the plate *could* be this one, and the result says so (`partial`).
 *
 * Names: case and spacing are ignored, and the whole name must agree (`*` in a typed pattern is any
 * run). Two people can share a name, so a match is only ever that: the same name.
 *
 * Phone numbers: only digits count, so spaces and dashes don't matter. In a typed pattern `?` is
 * one digit and `*` any run.
 *
 * Accounts: the last four digits, which is all a receipt shows. Others can share them.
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

function sameName(written: string, pattern: string): IdentifierMatch | undefined {
  const tidy = (s: string) => s.toLowerCase().trim().replace(/\s+/g, " ");
  const p = tidy(pattern);
  const same = p.includes("*") ? new RegExp(`^${p.split("*").map(escape).join(".*")}$`).test(tidy(written)) : p === tidy(written);
  return same ? { partial: false } : undefined;
}

/** A typed phone number pattern as a test of a number's digits. */
export function phonePattern(pattern: string): RegExp {
  const body = pattern.replace(/[^0-9?*]/g, "").replace(/\?/g, "[0-9]").replace(/\*/g, "[0-9]*");
  return new RegExp(`^${body}$`);
}

export const digitsOf = (number: string): string => number.replace(/[^0-9]/g, "");

const sameNumber = (written: string, pattern: string): IdentifierMatch | undefined =>
  digitsOf(pattern) !== "" && phonePattern(pattern).test(digitsOf(written)) ? { partial: false } : undefined;

const MATCHERS: Readonly<Record<IdentifierFormat, (recordValue: string, pattern: string) => IdentifierMatch | undefined>> = {
  plate: plateCouldBe,
  name: sameName,
  phone: sameNumber,
  account: sameNumber,
};

/** Whether a record's value of this format could be `pattern` (an entity's identifier, or a typed pattern). */
export function identifierMatch(format: IdentifierFormat, recordValue: string, pattern: string): IdentifierMatch | undefined {
  return MATCHERS[format](recordValue, pattern);
}

export function isIdentifierFormat(format: string): format is IdentifierFormat {
  return Object.hasOwn(MATCHERS, format);
}
