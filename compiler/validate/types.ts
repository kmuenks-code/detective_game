import type { BakedCase } from "../../engine/bake/bake";
import type { LoadError } from "../../engine/load/errors";

/** A problem a validator found in a baked case. Errors fail `case:check`; warnings don't. */
export interface Finding extends LoadError {
  severity: "error" | "warning";
  /** Which validator found it: physical, knowledge, noise, generated. */
  check: string;
}

export type Validator = (b: BakedCase) => Finding[];

/** Builds a finding located where `id` was authored (generated ids point at their generator). */
export function findingAt(
  b: BakedCase,
  check: string,
  id: string,
  message: string,
  opts: { subpath?: string; severity?: Finding["severity"] } = {},
): Finding {
  const o = b.origins.get(id);
  const base = o?.path ?? "";
  const path = opts.subpath ? (base ? `${base}.${opts.subpath}` : opts.subpath) : base;
  return { severity: opts.severity ?? "error", check, file: o?.file ?? "<unknown>", path, message };
}
